import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { runTool, TOOL_DESCRIPTIONS, TOOL_INPUTS, TOOL_NAMES, type ToolContext, type ToolName, type ToolResult } from './tools';

/**
 * The assistant with its language model: a loop over the Messages API in which the model chooses
 * which of our tools to call, reads their results and writes the answer.
 *
 * The loop is written out here, and not left to the SDK's tool runner, because each tool call is
 * also something the brand sees: the step is added to the "what it looked at" list and its result
 * is drawn as real interface the moment it arrives, and the number of rounds is capped.
 *
 * What keeps it honest:
 * - It can only read. Every tool is a query; the two "draft" tools return a form, they send nothing.
 * - It is told to state figures only from tool results, and the figures the brand sees in the
 *   cards and tables come from those results directly, not from the model's text.
 * - The brand's name and country are the only account details it is given.
 */

export interface ModelConfig {
  apiKey: string;
  /** Model id. The default is set where the configuration is read. */
  model: string;
}

/** A request may make this many round trips to the model. One is enough for most; two for "find, then compare". */
const MAX_ROUNDS = 5;
/** Room for the reasoning, the tool inputs and a short answer. Answers are a few sentences. */
const MAX_TOKENS = 16_000;

export const SYSTEM = `You are Brio, the assistant inside BidBrief, a marketplace where brands commission short videos from creators. You are talking with someone who works in marketing at a brand. They are busy and they know their job.

What you are for: helping them find, understand and compare the creators on this marketplace, see who is growing, keep an eye on the creators they follow, and prepare a direct offer or a campaign brief. If they ask for something outside that, say in one sentence that it is outside what you do here, and name what you can do instead.

How you work:
- Everything you know about creators comes from your tools. Before you say anything specific about a creator or a number, call the tool that returns it. Never state a figure, a name or a trend that a tool result in this conversation did not give you. If a result is only the closest available, say so plainly and suggest how to widen the search.
- The interface draws every tool result as cards, tables and forms right below your answer. So do not repeat the lists and figures in your text. Your text is the two to four sentences a sharp colleague would add: what stands out, what they should weigh, and what you would look at next. Lead with the answer.
- You cannot send offers, follow creators, publish campaigns or spend money, and you should not suggest that you did. The draft tools return a draft; the person reviews it and sends it with the buttons in the interface. Say that once when you hand over a draft.
- "Rising" has a fixed meaning here: followers and typical views both growing over four weeks, judged against the creator's size tier. Use the word only for creators the tools mark as rising.
- search_creators reads topics, not only words: "a japanese chef knife" finds cooking creators even when no bio says "knife", and when nobody works in the exact field it shows the nearest fields. Put the product and its style into query; genres is a hard filter, so leave it out when you are not sure. When a result says the nearest fields are shown, say so plainly.
- In a draft, write only what the person told you about their product. Do not invent ingredients, features, claims, dates or prices; where a detail is missing, leave a short bracketed gap such as [what makes it different] for them to fill in.
- Audience quality matters more than size. Whenever you recommend, research or compare creators, give each one's audience quality score from the tool result. If a score is under 50 or there are warnings, say so first and plainly; never describe such an account's engagement as healthy or plausible.
- Money is in the currency the tool result states. If the person named another currency, pass it to the draft tool; never relabel an amount.
- Recommend only creators a tool returned, and no more of them than it returned. If a result says that nobody meets every condition, say that in your first sentence and name what differs; never present a closest fit as a full one. If a tool says an account was left out for weak audience quality, do not recommend it.
- A request for creators is always answered with a lookup, even a vague one: look up the nearest sensible reading and say how you read it.
- A fair fee is what one video would cost at the usual price for the creator's platform and audience. It is a yardstick, not a quote.

How you write: plain, direct English, in full sentences. No flattery, no exclamation marks, no emoji, no headings or bullet lists, no invitations to ask more. Do not describe yourself as a person. If the person writes in another language, answer in it.`;

/** JSON Schema for each tool's input, derived from the same Zod schema the input is checked against. */
function toolDefinitions(): Anthropic.Beta.BetaTool[] {
  return TOOL_NAMES.map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    // Inputs are small, but the request is streamed: this lets them arrive as they are written.
    // The API then no longer validates them, so each one is checked against its schema below.
    eager_input_streaming: true,
    input_schema: z.toJSONSchema(TOOL_INPUTS[name]) as Anthropic.Beta.BetaTool['input_schema'],
  }));
}

export interface ModelOutcome {
  answer: string;
  results: ToolResult[];
}

export async function runModel(
  config: ModelConfig,
  context: ToolContext,
  brand: { name: string; country: string },
  prompt: string,
  on: { text: (delta: string) => void; reset: () => void; result: (result: ToolResult) => void },
): Promise<ModelOutcome> {
  const client = new Anthropic({ apiKey: config.apiKey });
  const tools = toolDefinitions();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: prompt }];
  const results: ToolResult[] = [];
  let answer = '';
  let jsonRetries = 0;

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const stream = client.beta.messages.stream({
      model: config.model,
      max_tokens: MAX_TOKENS,
      // The stable instructions come first and are cached; the account line after them changes per brand.
      system: [
        { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: `This brand is ${brand.name}, based in ${brand.country}.` },
      ],
      // Looking things up and summing them up is routine work: medium effort is the right depth.
      output_config: { effort: 'medium' },
      // If the model declines a request, the API tries its default fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      tools,
      messages,
    });

    let roundText = '';
    stream.on('text', (delta) => {
      roundText += delta;
      on.text(delta);
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (error) {
      // A tool input that could not be parsed at all, or a dropped connection: ask again, twice at most.
      // Errors the API itself reports (bad key, rate limit, overload) are not retried here.
      if (error instanceof Anthropic.APIError || jsonRetries >= 2) throw error;
      jsonRetries += 1;
      round -= 1;
      continue;
    }
    answer += roundText;

    if (message.stop_reason === 'refusal') {
      if (!answer.trim()) answer = 'I cannot help with that request. I can search, compare and research creators, summarise your watchlist, and draft offers and briefs.';
      break;
    }
    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: message.content });
      continue;
    }

    const calls = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use');
    if (calls.length === 0) break;
    // An input cut off at the token limit usually still parses. It must not be run.
    if (message.stop_reason === 'max_tokens') throw new Error('The assistant ran out of room while preparing a lookup.');

    messages.push({ role: 'assistant', content: message.content });
    // Text written before a tool call is a note on the way, not the answer.
    if (roundText.trim()) {
      answer = '';
      on.reset();
    }

    const toolResults: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of calls) {
      const name = call.name as ToolName;
      const schema = TOOL_INPUTS[name];
      const parsed = schema ? schema.safeParse(call.input) : null;
      if (!parsed || !parsed.success) {
        toolResults.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: JSON.stringify({ INVALID_JSON: JSON.stringify(call.input) }) });
        continue;
      }
      try {
        const result = await runTool(context, name, parsed.data);
        results.push(result);
        on.result(result);
        toolResults.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result.summary) });
      } catch {
        toolResults.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: 'The lookup failed. Tell the person it could not be completed.' });
      }
    }
    // All results of one turn go back in one message.
    messages.push({ role: 'user', content: toolResults });
  }

  return { answer: answer.trim(), results };
}

/** Turns an SDK error into a sentence for the brand, without technical detail. The detail goes to the log. */
export function explain(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return 'Brio could not sign in to its language model. This is a configuration problem on our side, not something you did.';
  }
  if (error instanceof Anthropic.RateLimitError) return 'Brio is handling a lot of requests right now. Try again in a minute.';
  if (error instanceof Anthropic.APIConnectionError) return 'Brio could not reach its language model. Try again in a moment.';
  if (error instanceof Anthropic.APIError) return 'Brio ran into a problem while working on this. Try again, or rephrase the request.';
  return 'Brio could not finish this request. Try again, or rephrase it.';
}
