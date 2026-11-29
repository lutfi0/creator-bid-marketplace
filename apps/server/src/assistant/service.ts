import type { CreatorRow, Queryable } from '@bidbrief/infra';
import { explain, runModel } from './model';
import { explainCompatible, runCompatibleModel } from './model-compatible';
import { groundingProblems } from './grounding';
import { askedConditions, blocksOf, describe, runRules } from './rules';
import type { AssistantBlock, AssistantStep, ToolContext, ToolResult } from './tools';

/**
 * Brio, the assistant for brands: one request in, a short answer and a set of drawn results out.
 *
 * Two engines sit behind this one function. With ASSISTANT_API_KEY set, a language model chooses
 * the tools and writes the answer. Without it, a rule-based engine does (see `rules.ts`). The
 * brand's interface is the same in both cases and never names a vendor, a model or a key: those
 * are how the service is built, not what the brand buys.
 */

export interface AssistantConfig {
  /** Key for the language model. Empty or missing: the rule-based engine runs. */
  apiKey?: string | null;
  model?: string;
  /**
   * Address of a provider that speaks the OpenAI chat-completions format, for example
   * https://openrouter.ai/api/v1. Set: that provider is used. Empty: the Claude API is used.
   */
  baseUrl?: string | null;
  /** Requests a brand may make per calendar month before it is asked to wait. */
  monthlyAllowance?: number;
}

export const DEFAULT_MODEL = 'claude-opus-5-5';
export const DEFAULT_MONTHLY_ALLOWANCE = 200;

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Required<AssistantConfig> {
  const allowance = Number(env.ASSISTANT_MONTHLY_REQUESTS);
  return {
    apiKey: env.ASSISTANT_API_KEY?.trim() || null,
    model: env.ASSISTANT_MODEL?.trim() || DEFAULT_MODEL,
    baseUrl: env.ASSISTANT_BASE_URL?.trim() || null,
    monthlyAllowance: Number.isFinite(allowance) && allowance > 0 ? Math.floor(allowance) : DEFAULT_MONTHLY_ALLOWANCE,
  };
}

export type Engine = 'model' | 'rules';
export const engineOf = (config: AssistantConfig): Engine => (config.apiKey ? 'model' : 'rules');

/** Printed once when the server starts, so whoever runs it knows which assistant they are looking at. */
export function startupNotice(config: AssistantConfig): string {
  return engineOf(config) === 'model'
    ? `Assistant (Brio): running with its language model (${config.baseUrl ? `OpenAI-compatible provider at ${config.baseUrl}` : 'Claude API'}, model ${config.model ?? DEFAULT_MODEL}).`
    : 'Assistant (Brio): ASSISTANT_API_KEY is not set, so it runs WITHOUT a language model. A rule-based engine answers straightforward requests with the same tools. The page says so to the brand. Set ASSISTANT_API_KEY to use the model.';
}

export interface AssistantRequestRow {
  id: string;
  advertiser_id: string;
  prompt: string;
  engine: Engine;
  status: 'running' | 'done' | 'failed';
  answer: string;
  steps: AssistantStep[];
  blocks: AssistantBlock[];
  created_at: Date;
  finished_at: Date | null;
}

export function requestView(row: AssistantRequestRow) {
  return {
    id: row.id,
    prompt: row.prompt,
    status: row.status,
    answer: row.answer,
    steps: row.steps,
    blocks: row.blocks,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

/** How much of this month's allowance the brand has used. */
export async function usage(db: Queryable, advertiserId: string, config: AssistantConfig) {
  const { rows } = await db.query<{ used: number }>(
    // A request that failed gave nothing, so it does not count.
    `SELECT count(*)::int AS used FROM assistant_requests WHERE advertiser_id = $1 AND status <> 'failed' AND created_at >= date_trunc('month', now())`,
    [advertiserId],
  );
  const allowance = config.monthlyAllowance ?? DEFAULT_MONTHLY_ALLOWANCE;
  const used = rows[0]?.used ?? 0;
  return { used, allowance, remaining: Math.max(0, allowance - used) };
}

export async function listRequests(db: Queryable, advertiserId: string, limit = 30): Promise<AssistantRequestRow[]> {
  // A request that was cut off (the server stopped mid-answer) is not offered for reopening.
  return (
    await db.query<AssistantRequestRow>(
      `SELECT * FROM assistant_requests WHERE advertiser_id = $1 AND status <> 'running' ORDER BY created_at DESC LIMIT $2`,
      [advertiserId, limit],
    )
  ).rows;
}

export async function getRequest(db: Queryable, advertiserId: string, requestId: string): Promise<AssistantRequestRow | null> {
  return (await db.query<AssistantRequestRow>('SELECT * FROM assistant_requests WHERE id = $1 AND advertiser_id = $2', [requestId, advertiserId])).rows[0] ?? null;
}

export type AssistantEvent =
  | { type: 'step'; step: AssistantStep }
  | { type: 'block'; block: AssistantBlock }
  | { type: 'text'; delta: string }
  /** What was written so far was a note before a lookup, not the answer: start the text again. */
  | { type: 'reset' }
  | { type: 'done'; request: ReturnType<typeof requestView> }
  | { type: 'error'; message: string };

/**
 * Runs one request: stores it, lets the engine work while `emit` reports progress, stores the
 * outcome. The row written here is all the assistant ever writes; the tools only read.
 */
export async function ask(
  db: Queryable,
  config: AssistantConfig,
  context: ToolContext,
  brand: { name: string; country: string },
  prompt: string,
  emit: (event: AssistantEvent) => void,
  log: { error: (details: object, message: string) => void } = { error: () => undefined },
): Promise<AssistantRequestRow> {
  const engine = engineOf(config);
  const created = await db.query<AssistantRequestRow>(
    'INSERT INTO assistant_requests (advertiser_id, prompt, engine) VALUES ($1, $2, $3) RETURNING *',
    [context.advertiserId, prompt, engine],
  );
  const request = created.rows[0] as AssistantRequestRow;
  // What the person said in so many words (a country, a size) holds for every lookup made for them.
  context = { ...context, asked: askedConditions(prompt) };

  const results: ToolResult[] = [];
  const onResult = (result: ToolResult): void => {
    results.push(result);
    emit({ type: 'step', step: result.step });
    if (result.block) emit({ type: 'block', block: result.block });
  };

  let answer = '';
  let status: 'done' | 'failed' = 'done';
  try {
    if (engine === 'model') {
      const on = { text: (delta: string) => emit({ type: 'text', delta }), reset: () => emit({ type: 'reset' }), result: onResult };
      const outcome = config.baseUrl
        ? await runCompatibleModel({ baseUrl: config.baseUrl, apiKey: config.apiKey as string, model: config.model ?? DEFAULT_MODEL }, context, brand, prompt, on)
        : await runModel({ apiKey: config.apiKey as string, model: config.model ?? DEFAULT_MODEL }, context, brand, prompt, on);
      answer = outcome.answer;

      // The model's part ends here. What follows holds whichever model it is.
      if (blocksOf(results).length === 0) {
        // It answered without showing anyone: look it up by rule, so there is always a result.
        const found = await runRules(context, prompt, onResult);
        answer = found.answer;
        emit({ type: 'reset' });
        emit({ type: 'text', delta: answer });
      } else {
        const creators = (await db.query<CreatorRow>('SELECT * FROM creators')).rows;
        const problems = groundingProblems(answer, results, creators, prompt);
        if (problems.length > 0) {
          log.error({ requestId: request.id, problems }, 'assistant text replaced: it said more than the lookups did');
          answer = results.filter((result) => result.block).map((result) => describe(result, creators)).join('\n\n');
          emit({ type: 'reset' });
          emit({ type: 'text', delta: answer });
        }
      }
    } else {
      const outcome = await runRules(context, prompt, onResult);
      answer = outcome.answer;
      emit({ type: 'text', delta: answer });
    }
  } catch (error) {
    // The brand reads a sentence. The cause, which may name the provider, stays in the server log.
    log.error({ err: error, requestId: request.id }, 'assistant request failed');
    status = 'failed';
    answer = engine === 'model' ? (config.baseUrl ? explainCompatible(error) : explain(error)) : 'Brio could not finish this request. Try again, or rephrase it.';
    // When the model is unavailable before it looked anything up, the rule-based engine answers
    // instead, and says that it did.
    if (engine === 'model' && results.length === 0) {
      try {
        const simpler = await runRules(context, prompt, onResult);
        if (results.length > 0) {
          answer = `Brio’s full engine is unavailable just now, so this is a simpler answer. ${simpler.answer}`;
          status = 'done';
          emit({ type: 'reset' });
          emit({ type: 'text', delta: answer });
        }
      } catch (second) {
        log.error({ err: second, requestId: request.id }, 'assistant fallback failed');
      }
    }
    if (status === 'failed') emit({ type: 'error', message: answer });
  }

  const finished = await db.query<AssistantRequestRow>(
    `UPDATE assistant_requests SET status = $2, answer = $3, steps = $4, blocks = $5, finished_at = now() WHERE id = $1 RETURNING *`,
    [request.id, status, answer, JSON.stringify(results.map((result) => result.step)), JSON.stringify(blocksOf(results))],
  );
  const row = finished.rows[0] as AssistantRequestRow;
  emit({ type: 'done', request: requestView(row) });
  return row;
}

/** Things to try, shown under the prompt field. The last ones depend on who the brand follows. */
export async function suggestions(db: Queryable, advertiserId: string): Promise<string[]> {
  const focus = await db.query<{ genre: string | null; market: string | null }>(
    `SELECT (SELECT g FROM campaigns c, unnest(c.genres) AS g WHERE c.advertiser_id = $1 GROUP BY g ORDER BY count(*) DESC, g LIMIT 1) AS genre,
            (SELECT market FROM campaigns WHERE advertiser_id = $1 GROUP BY market ORDER BY count(*) DESC, market LIMIT 1) AS market`,
    [advertiserId],
  );
  const followed = await db.query<{ display_name: string }>(
    `SELECT c.display_name FROM watchlist w JOIN creators c ON c.id = w.creator_id WHERE w.advertiser_id = $1 ORDER BY w.created_at LIMIT 2`,
    [advertiserId],
  );
  const genre = focus.rows[0]?.genre ?? 'beauty';
  const country = { DE: 'Germany', FR: 'France', UK: 'the UK', US: 'the United States' }[focus.rows[0]?.market ?? 'DE'] ?? 'Germany';
  const names = followed.rows.map((row) => row.display_name);
  return [
    `Find ${genre} creators in ${country} with high engagement`,
    `Who is rising in ${genre} right now?`,
    names[0] ? `Research ${names[0]}` : 'Find fashion creators under 100K followers on TikTok',
    names.length === 2 ? `Compare ${names[0]} and ${names[1]}` : 'How is my watchlist doing?',
    names[0] ? `Draft a direct offer to ${names[0]} about our new product` : 'Draft a campaign brief for our new product',
  ];
}
