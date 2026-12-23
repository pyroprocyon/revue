import { describe, expect, it } from 'vitest';
import { usableEmailAddress } from './emailAddress';

const longLocalPart = 'a'.repeat(64);
/** 254 characters, the longest address the server accepts. */
const longest = `${longLocalPart}@${`${'b'.repeat(62)}.`.repeat(2)}${'c'.repeat(60)}.co`;

describe('a typed email address', () => {
  it.each([
    ['  Ana.Reyes@Example.COM ', 'ana.reyes@example.com'],
    ["o'brien+revue@mail.example.ph", "o'brien+revue@mail.example.ph"],
    [longest, longest],
  ])('is sent as the server saves it: %s', (typed, saved) => {
    expect(usableEmailAddress(typed)).toBe(saved);
  });

  it.each([
    '',
    'ana',
    '@example.com',
    'ana@',
    'ana@example',
    'ana@@example.com',
    'ana@example..com',
    'ana@-example.com',
    'ana reyes@example.com',
    '.ana@example.com',
    'ana.@example.com',
    'aña@example.com',
    `a${longLocalPart}@example.com`,
    longest.replace('.co', '.com'),
  ])('is refused before it is sent: %s', (typed) => {
    expect(usableEmailAddress(typed)).toBeUndefined();
  });
});
