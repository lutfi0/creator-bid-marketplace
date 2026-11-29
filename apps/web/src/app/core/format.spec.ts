import { formatAmount, formatCompact, formatCountdown, formatMoney, formatPercent, initials, parseAmount, parseCount, parsePercent } from './format';

describe('money', () => {
  it('shows whole amounts without decimals and others with two', () => {
    expect(formatAmount(42_000)).toBe('420');
    expect(formatAmount(42_050)).toBe('420.50');
    expect(formatAmount(1_240_000)).toBe('12,400');
    expect(formatAmount(1500, 'always')).toBe('15.00');
    expect(formatMoney(65_217, 'EUR')).toBe('652.17 EUR');
  });

  it('parses what a person types and refuses the rest', () => {
    expect(parseAmount('420')).toBe(42_000);
    expect(parseAmount('420.5')).toBe(42_050);
    expect(parseAmount('1,200')).toBe(120_000);
    expect(parseAmount(' 15.00 ')).toBe(1500);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('12,3456')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  it('reads a decimal comma as a decimal, and separators between thousands as such', () => {
    expect(parseAmount('9,5')).toBe(950);
    expect(parseAmount('45,50')).toBe(4550);
    expect(parseAmount('120.50')).toBe(12_050);
    expect(parseAmount('5.000')).toBe(500_000);
    expect(parseAmount('5,000')).toBe(500_000);
    expect(parseAmount('1.200,50')).toBe(120_050);
    expect(parseAmount('1,200.50')).toBe(120_050);
    expect(parseAmount('1.000.000')).toBe(100_000_000);
    expect(parseAmount('5000 €')).toBe(500_000);
    expect(parseAmount('12.34.5')).toBeNull();
    expect(parseAmount('0.500')).toBeNull();
    expect(parseAmount('1,20,000')).toBeNull();
  });

  it('reads follower counts and percentages as people write them', () => {
    expect(parseCount('54000')).toBe(54_000);
    expect(parseCount('54.000')).toBe(54_000);
    expect(parseCount('54k')).toBe(54_000);
    expect(parseCount('1,4M')).toBe(1_400_000);
    expect(parseCount('54,5')).toBeNull();
    expect(parsePercent('8,4')).toBe(8.4);
    expect(parsePercent('80%')).toBe(80);
    expect(parsePercent('120')).toBeNull();
  });
});

describe('numbers', () => {
  it('shortens large counts', () => {
    expect(formatCompact(8_000)).toBe('8K');
    expect(formatCompact(128_000)).toBe('128K');
    expect(formatCompact(1_400_000)).toBe('1.4M');
    expect(formatCompact(950)).toBe('950');
  });

  it('formats fractions as percentages', () => {
    expect(formatPercent(0.089)).toBe('8.9%');
    expect(formatPercent(0.15)).toBe('15%');
    expect(formatPercent(0.78, 0)).toBe('78%');
  });
});

describe('countdown', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const at = (seconds: number): string => new Date(now + seconds * 1000).toISOString();

  it('uses the two largest units', () => {
    expect(formatCountdown(at(2 * 86_400 + 4 * 3600 + 50), now)).toBe('2d 4h');
    expect(formatCountdown(at(3 * 3600 + 12 * 60), now)).toBe('3h 12m');
    expect(formatCountdown(at(4 * 60 + 5), now)).toBe('4m 05s');
    expect(formatCountdown(at(9), now)).toBe('9s');
  });

  it('never goes below zero', () => {
    expect(formatCountdown(at(-30), now)).toBe('0s');
  });
});

describe('initials', () => {
  it('takes the first and last word, or the first two letters of a single word', () => {
    expect(initials('Mila Brandt')).toBe('MB');
    expect(initials('Luma Beauty')).toBe('LB');
    expect(initials('Finly')).toBe('FI');
    expect(initials('maya.ortiz')).toBe('MO');
  });
});
