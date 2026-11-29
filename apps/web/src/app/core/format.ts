import { Pipe, type PipeTransform } from '@angular/core';
import type { BidVerdict, CampaignType, Currency, Genre, LossReason, Market, Platform, Requirement, ScoreLine } from '@bidbrief/domain';

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 42000 minor units as "420", or "420.50" when there are cents. `always` keeps the two decimals. */
export function formatAmount(minor: number, decimals: 'auto' | 'always' = 'auto'): string {
  const value = minor / 100;
  return decimals === 'always' || minor % 100 !== 0 ? cents.format(value) : whole.format(value);
}

export function formatMoney(minor: number, currency: Currency, decimals: 'auto' | 'always' = 'auto'): string {
  return `${formatAmount(minor, decimals)} ${currency}`;
}

export function formatNumber(value: number): string {
  return whole.format(value);
}

/** 128000 as "128K", 1400000 as "1.4M". */
export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 1_000) return `${trim(value / 1_000)}K`;
  return String(value);
}

function trim(value: number): string {
  return value >= 100 ? String(Math.round(value)) : String(Math.round(value * 10) / 10);
}

export function formatPercent(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits).replace(/\.0+$/, '')}%`;
}

/** Time left until `deadline`, as "2d 4h", "3h 12m", "4m 05s" or "0s". */
export function formatCountdown(deadline: string | Date, now: number): string {
  const seconds = Math.max(0, Math.floor((new Date(deadline).getTime() - now) / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${seconds}s`;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export function formatDate(value: string | Date): string {
  return dayMonth.format(new Date(value));
}

/**
 * When a campaign closes, said calmly. Offers are sealed and can be changed until the end, so
 * there is nothing to race: a date is enough until the last day, and seconds are never shown.
 */
export function formatClosing(deadline: string | Date, now: number): { text: string; soon: boolean } {
  const left = new Date(deadline).getTime() - now;
  if (left <= 0) return { text: 'Closing now', soon: true };
  const minutes = Math.ceil(left / 60_000);
  if (minutes <= 1) return { text: 'Closes in under a minute', soon: true };
  if (minutes < 60) return { text: `Closes in ${minutes} min`, soon: true };
  if (minutes < 24 * 60) return { text: `Closes in ${Math.round(minutes / 60)}h`, soon: false };
  return { text: `Closes ${formatDate(deadline)}`, soon: false };
}

/** "just now", "12 min ago", "3h ago", "2d ago", then a date. */
export function formatAgo(value: string | Date, now: number): string {
  const minutes = Math.max(0, Math.floor((now - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d ago`;
  return formatDate(value);
}

const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function formatDateTime(value: string | Date): string {
  return dateTime.format(new Date(value));
}

/**
 * Reads a number the way people in this market type it: with a decimal point or a decimal comma,
 * with or without separators between the thousands.
 *
 * - Both marks present ("1.200,50", "1,200.50"): the last one is the decimal mark.
 * - One mark, several times ("1.200.000"): thousands.
 * - One mark, once, followed by exactly three digits ("5.000", "1,200"): thousands.
 * - One mark, once, followed by fewer digits ("9,5", "45.50"): decimal.
 *
 * Anything else is refused. Guessing wrong here once turned a counter of 45.50 into 4,550.
 */
export function parseNumber(text: string, decimals = 2): number | null {
  const cleaned = text.replace(/[\s\u00a0']/g, '');
  if (!/^\d[\d.,]*$/.test(cleaned) && !/^\d+[.,]$/.test(cleaned)) return null;
  const marks = cleaned.match(/[.,]/g) ?? [];
  if (marks.length === 0) return Number(cleaned);

  const last = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  const mark = cleaned[last]!;
  const tail = cleaned.slice(last + 1);
  const mixed = marks.some((m) => m !== mark);
  const grouped = (whole: string, separator: string): boolean => {
    const parts = whole.split(separator);
    return /^[1-9]\d{0,2}$/.test(parts[0]!) && parts.slice(1).every((part) => /^\d{3}$/.test(part));
  };

  if (!mixed && (marks.length > 1 || tail.length === 3)) {
    return grouped(cleaned, mark) ? Number(cleaned.split(mark).join('')) : null;
  }
  const whole = cleaned.slice(0, last);
  const other = mark === '.' ? ',' : '.';
  if (tail.length > decimals) return null;
  if (mixed && (whole.includes(mark) || !grouped(whole, other))) return null;
  if (!mixed && !/^\d+$/.test(whole)) return null;
  return Number(`${whole.split(other).join('')}.${tail || '0'}`);
}

/** Parses what a person types into a money field ("420", "420,50", "1.200", "5000 €") into minor units. */
export function parseAmount(text: string): number | null {
  const value = parseNumber(text.replace(/€|\$|\bEUR\b|\bUSD\b/gi, ''));
  return value === null ? null : Math.round(value * 100);
}

/** A count such as followers: "54000", "54.000", "54,000", "54k", "1,4M". */
export function parseCount(text: string): number | null {
  const match = /^(.*?)\s*([km])?$/i.exec(text.trim());
  if (!match) return null;
  const factor = match[2]?.toLowerCase() === 'm' ? 1_000_000 : match[2] ? 1_000 : 1;
  const value = parseNumber(match[1] ?? '', factor === 1 ? 0 : 2);
  if (value === null) return null;
  const count = Math.round(value * factor);
  return count <= 1_000_000_000 ? count : null;
}

/** A percentage between 0 and 100: "8.4", "8,4", "80%". */
export function parsePercent(text: string): number | null {
  const value = parseNumber(text.replace(/%/g, ''));
  return value === null || value > 100 ? null : value;
}

export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s.]/gu, '')
    .split(/[\s.]+/)
    .filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words.length > 1 ? words[words.length - 1]?.[0] : words[0]?.[1];
  return (first + (second ?? '')).toUpperCase();
}

/* Labels: one place that turns codes into words. */

export const PLATFORM_LABEL: Record<Platform, string> = { tiktok: 'TikTok', instagram: 'Instagram Reel' };
export const MARKET_LABEL: Record<Market, string> = { DE: 'Germany', FR: 'France', UK: 'United Kingdom', US: 'United States' };
export const TYPE_LABEL: Record<CampaignType, string> = { product: 'Product', music: 'Music', app: 'App' };

export function genreLabel(genre: Genre): string {
  return genre.charAt(0).toUpperCase() + genre.slice(1);
}

export const LOSS_REASON: Record<LossReason, string> = {
  exceeds_remaining_budget: 'Lower-cost offers used the budget first',
  above_max_cpm: 'Above the advertiser’s maximum CPM',
  above_creator_cap: 'Above the limit per creator',
  below_minimum: 'Below the minimum offer',
};

export const REQUIREMENT_LABEL: Record<Requirement, string> = {
  platform: 'are on another platform',
  market: 'have their audience in another market',
  genre: 'do not cover these genres',
  min_followers: 'have too few followers',
  min_engagement: 'are below the minimum engagement',
  no_views: 'have no views in this market',
  ceiling_too_low: 'are too small for an offer to make sense',
  too_large: 'are far larger than your limit per creator',
};

export const SCORE_PART_LABEL: Record<ScoreLine['part'], string> = {
  audience: 'Audience in market',
  genre: 'Genre fit',
  engagement: 'Engagement',
  scale: 'Size fits the campaign',
};

export const VERDICT_TONE: Record<BidVerdict, 'good' | 'warn' | 'bad'> = {
  at_or_below_target: 'good',
  above_target: 'warn',
  above_max_cpm: 'bad',
  above_creator_cap: 'bad',
  below_minimum: 'bad',
};

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(minor: number | null | undefined, currency: Currency, decimals: 'auto' | 'always' = 'auto'): string {
    return minor === null || minor === undefined ? '–' : formatMoney(minor, currency, decimals);
  }
}

@Pipe({ name: 'amount' })
export class AmountPipe implements PipeTransform {
  transform(minor: number | null | undefined, decimals: 'auto' | 'always' = 'auto'): string {
    return minor === null || minor === undefined ? '–' : formatAmount(minor, decimals);
  }
}

@Pipe({ name: 'num' })
export class NumberPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return value === null || value === undefined ? '–' : formatNumber(value);
  }
}

@Pipe({ name: 'compact' })
export class CompactPipe implements PipeTransform {
  transform(value: number): string {
    return formatCompact(value);
  }
}

@Pipe({ name: 'percent' })
export class PercentPipe implements PipeTransform {
  transform(fraction: number, digits = 1): string {
    return formatPercent(fraction, digits);
  }
}

@Pipe({ name: 'date' })
export class DatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    return value ? formatDate(value) : '\u2013';
  }
}

@Pipe({ name: 'dateTime' })
export class DateTimePipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    return value ? formatDateTime(value) : '–';
  }
}
