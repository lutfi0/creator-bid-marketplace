/**
 * How a card is typed: the number in the groups printed on that kind of card, the date as MM/YY and
 * the security code with as many digits as the card has. This shapes what is on the screen and
 * nothing else; whether a card is good is for the payment provider to say.
 */

export type CardKind = 'visa' | 'mastercard' | 'amex' | 'other';

export const CARD_NAME: Record<CardKind, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', other: '' };

const digitsOf = (text: string): string => text.replace(/\D/g, '');

export function cardKind(number: string): CardKind {
  const digits = digitsOf(number);
  if (/^4/.test(digits)) return 'visa';
  if (/^3[47]/.test(digits)) return 'amex';
  // Mastercard: 51 to 55, and 2221 to 2720.
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(digits)) return 'mastercard';
  return 'other';
}

/** American Express has 15 digits and a code of four; the others have up to 19 digits and a code of three. */
export const numberDigits = (kind: CardKind): number => (kind === 'amex' ? 15 : kind === 'mastercard' ? 16 : 19);
export const codeDigits = (kind: CardKind): number => (kind === 'amex' ? 4 : 3);

export function formatCardNumber(text: string): string {
  const kind = cardKind(text);
  const digits = digitsOf(text).slice(0, numberDigits(kind));
  if (kind === 'amex') return [digits.slice(0, 4), digits.slice(4, 10), digits.slice(10)].filter(Boolean).join(' ');
  return digits.match(/.{1,4}/g)?.join(' ') ?? '';
}

/**
 * MM/YY from whatever was typed. A month that can only have one digit gets its zero at once, and the
 * stroke appears with the first digit of the year, so that deleting backwards never gets stuck on it.
 */
export function formatExpiry(text: string): string {
  // A pasted or filled-in date with a four-digit year, such as 12/2034.
  const full = /^\s*(\d{1,2})\s*\/\s*20(\d{2})\s*$/.exec(text);
  if (full) return `${full[1]!.padStart(2, '0')}/${full[2]}`;
  let digits = digitsOf(text);
  if (/^[2-9]/.test(digits) || /^1\s*\//.test(text.trim())) digits = `0${digits}`;
  digits = digits.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export const formatCode = (text: string, kind: CardKind): string => digitsOf(text).slice(0, codeDigits(kind));

/**
 * Writes the formatted text into the field and keeps the caret behind the same digit, so that typing
 * or deleting in the middle does not jump to the end.
 */
export function reformat(input: HTMLInputElement, format: (text: string) => string): string {
  const typed = input.value;
  const caret = input.selectionStart ?? typed.length;
  const before = digitsOf(typed.slice(0, caret)).length;
  const next = format(typed);
  input.value = next;
  let position = next.length;
  if (caret < typed.length) {
    position = 0;
    for (let seen = 0; position < next.length && seen < before; position += 1) if (/\d/.test(next[position]!)) seen += 1;
  }
  input.setSelectionRange(position, position);
  return next;
}
