import { describe, expect, it } from 'vitest';
import { cardKind, formatCardNumber, formatCode, formatExpiry } from './card';

describe('card fields', () => {
  it('groups a number the way the card prints it', () => {
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('4242 4242-4242 4242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(formatCardNumber('42424')).toBe('4242 4');
    expect(formatCardNumber('abc')).toBe('');
  });

  it('stops at the length of the card', () => {
    expect(formatCardNumber('55555555555544449999')).toBe('5555 5555 5555 4444');
    expect(formatCardNumber('3782822463100059999')).toBe('3782 822463 10005');
  });

  it('knows the kind from the first digits', () => {
    expect(['4', '51', '2221', '2720', '34', '37', '6011'].map(cardKind)).toEqual(['visa', 'mastercard', 'mastercard', 'mastercard', 'amex', 'amex', 'other']);
  });

  it('writes the date as MM/YY', () => {
    expect(['1', '12', '123', '1234'].map(formatExpiry)).toEqual(['1', '12', '12/3', '12/34']);
    expect(formatExpiry('5')).toBe('05');
    expect(formatExpiry('534')).toBe('05/34');
    expect(formatExpiry('1/')).toBe('01');
    expect(formatExpiry('12/2034')).toBe('12/34');
    expect(formatExpiry('12345')).toBe('12/34');
    // Deleting the last digit of the year takes the stroke with it.
    expect(formatExpiry('12/')).toBe('12');
  });

  it('gives the security code the digits of the card', () => {
    expect(formatCode('12a345', 'visa')).toBe('123');
    expect(formatCode('12345', 'amex')).toBe('1234');
  });
});
