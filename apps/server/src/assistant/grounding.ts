import type { CreatorRow } from '@bidbrief/infra';
import type { ToolResult } from './tools';

/**
 * Whether the sentences a language model wrote rest on what was actually looked up.
 *
 * The cards under the answer come straight from the database. The text above them is written by
 * the model, which can name someone it never looked up or state a figure no lookup returned. Both
 * are checked here; a text that fails is replaced by sentences written from the results.
 */

/** Every number that appears anywhere in the results, exactly as it stands there. */
function knownNumbers(value: unknown, out: number[]): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.push(Math.abs(value));
  } else if (typeof value === 'string') {
    for (const match of value.matchAll(/\d+(?:[.,]\d+)*/g)) out.push(Number(match[0].replace(/,/g, '')));
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) knownNumbers(item, out);
  }
}

/**
 * Whether a written figure is one of the known ones, give or take rounding. A percentage may be
 * stored as a fraction and an amount in cents; nothing else is converted, so that a made-up figure
 * cannot pass by chance resemblance to something unrelated.
 */
function isKnown(value: number, unit: string, known: readonly number[]): boolean {
  const close = (other: number) => Math.abs(other - value) <= Math.max(unit === '%' ? 0.6 : 0.5, value * 0.05);
  if (unit === '%') return known.some((n) => close(n) || (n <= 3 && close(n * 100)));
  if (unit) return known.some(close);
  return known.some((n) => close(n) || (Number.isInteger(n) && n >= 100 && close(n / 100)));
}

/** Numbers that are part of how the product works, not facts about a creator. */
const FIXED = new Set([100, 1000, 15, 30, 14, 24, 48, 90]);

export function groundingProblems(answer: string, results: readonly ToolResult[], creators: readonly CreatorRow[], prompt: string): string[] {
  const problems: string[] = [];
  const looked = JSON.stringify(results.map((result) => [result.summary, result.block]));

  for (const creator of creators) {
    const mentioned = answer.includes(creator.display_name) || answer.includes(`@${creator.handle}`);
    if (mentioned && !looked.includes(creator.display_name) && !prompt.includes(creator.display_name)) problems.push(`names ${creator.display_name}, who was not looked up`);
  }

  const known: number[] = [];
  for (const result of results) knownNumbers([result.summary, result.block], known);
  knownNumbers(prompt, known);
  for (const match of answer.matchAll(/(\d+(?:,\d{3})*(?:\.\d+)?)\s?(%|[KkMm](?![a-z])|thousand|million)?/g)) {
    const written = Number(match[1]!.replace(/,/g, ''));
    const unit = (match[2] ?? '').toLowerCase();
    // Small counts ("two of the three", "four weeks") and fixed figures of the product are not claims.
    if (!unit && (written <= 12 || FIXED.has(written))) continue;
    const value = unit === 'k' || unit === 'thousand' ? written * 1_000 : unit === 'm' || unit === 'million' ? written * 1_000_000 : written;
    if (!isKnown(value, unit, known)) problems.push(`states ${match[0].trim()}, which no lookup returned`);
  }
  return problems;
}
