import { z } from 'zod';
import { SYSTEM, type ModelOutcome } from './model';
import { runTool, TOOL_DESCRIPTIONS, TOOL_INPUTS, TOOL_NAMES, type ToolContext, type ToolName, type ToolResult } from './tools';

/**
 * The assistant on any provider that speaks the OpenAI chat-completions format (OpenRouter,
 * NVIDIA, a self-hosted model, and many others). Chosen when ASSISTANT_BASE_URL is set.
 *
 * It is the same loop as `model.ts` with the same instructions, the same seven read-only tools and
 * the same cap on rounds, so swapping the provider changes who writes the sentences and nothing
 * about what the assistant may do. The model has to support tool calling; one that does not will
 * answer without looking anything up, and its instructions tell it to say so.
 *
 * Plain `fetch`, no SDK: the format is small, and this keeps the provider a matter of three
 * environment variables. The answer of each round arrives whole, not word by word.
 */

export interface CompatibleConfig {
  /** For example https://openrouter.ai/api/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
}

const MAX_ROUNDS = 5;
const MAX_TOKENS = 4_000;
const TIMEOUT_MS = 90_000;

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** An error the provider reported, kept apart from our own so it can be explained to the brand. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function toolDefinitions() {
  return TOOL_NAMES.map((name) => ({
    type: 'function' as const,
    function: { name, description: TOOL_DESCRIPTIONS[name], parameters: z.toJSONSchema(TOOL_INPUTS[name]) },
  }));
}

async function complete(config: CompatibleConfig, messages: Message[]): Promise<{ content: string; calls: ToolCall[]; cutOff: boolean }> {
  const response = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({ model: config.model, messages, tools: toolDefinitions(), tool_choice: 'auto', max_tokens: MAX_TOKENS, temperature: 0.2 }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) throw new ProviderError(response.status, text.slice(0, 500));
  const body = JSON.parse(text) as { error?: { message?: string }; choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
  // Some gateways answer 200 with an error inside.
  if (body.error) throw new ProviderError(502, body.error.message ?? 'provider error');
  const choice = body.choices?.[0];
  if (!choice?.message) throw new ProviderError(502, 'empty answer from the provider');
  return { content: choice.message.content ?? '', calls: choice.message.tool_calls ?? [], cutOff: choice.finish_reason === 'length' };
}

export async function runCompatibleModel(
  config: CompatibleConfig,
  context: ToolContext,
  brand: { name: string; country: string },
  prompt: string,
  on: { text: (delta: string) => void; reset: () => void; result: (result: ToolResult) => void },
): Promise<ModelOutcome> {
  const messages: Message[] = [
    { role: 'system', content: `${SYSTEM}\n\nThis brand is ${brand.name}, based in ${brand.country}.` },
    { role: 'user', content: prompt },
  ];
  const results: ToolResult[] = [];
  let answer = '';

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const reply = await complete(config, messages);
    if (reply.calls.length === 0) {
      // The page shows plain text. Some models mark words as bold anyway; the marks are dropped.
      answer = reply.content.replace(/\*\*(.+?)\*\*/g, '$1');
      on.text(answer);
      break;
    }
    // An input cut off at the token limit must not be run.
    if (reply.cutOff) throw new Error('The assistant ran out of room while preparing a lookup.');

    messages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.calls });
    for (const call of reply.calls) {
      const name = call.function.name as ToolName;
      const schema = TOOL_INPUTS[name];
      let input: unknown;
      try {
        input = JSON.parse(call.function.arguments || '{}');
      } catch {
        input = undefined;
      }
      const parsed = schema && input !== undefined ? schema.safeParse(input) : null;
      if (!parsed || !parsed.success) {
        messages.push({ role: 'tool', tool_call_id: call.id, content: 'The input for this lookup was not valid. Check the tool description and try once more.' });
        continue;
      }
      try {
        const result = await runTool(context, name, parsed.data);
        results.push(result);
        on.result(result);
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result.summary) });
      } catch {
        messages.push({ role: 'tool', tool_call_id: call.id, content: 'The lookup failed. Tell the person it could not be completed.' });
      }
    }
  }

  if (!answer.trim() && results.length > 0) {
    answer = 'Here is what I found. The details are below.';
    on.text(answer);
  }
  return { answer: answer.trim(), results };
}

/** A sentence for the brand, without technical detail. The detail goes to the server log. */
export function explainCompatible(error: unknown): string {
  if (error instanceof ProviderError) {
    if (error.status === 401 || error.status === 402 || error.status === 403) return 'Brio could not sign in to its language model. This is a configuration problem on our side, not something you did.';
    if (error.status === 429) return 'Brio is handling a lot of requests right now. Try again in a minute.';
    if (error.status === 404) return 'Brio’s language model is not available. This is a configuration problem on our side, not something you did.';
    return 'Brio ran into a problem while working on this. Try again, or rephrase the request.';
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'TypeError')) return 'Brio could not reach its language model. Try again in a moment.';
  return 'Brio could not finish this request. Try again, or rephrase it.';
}
