import { describe, expect, it } from 'vitest';
import { safeAccountReturnPath } from './accountReturnPath';

describe('account return destination', () => {
  it('permits only a local set preview or supported workspace destination', () => {
    expect(safeAccountReturnPath('/library')).toBe('/library');
    for (const path of ['/today', '/wins', '/account', '/review', '/you'])
      expect(safeAccountReturnPath(path)).toBe(path);
    expect(safeAccountReturnPath('/library?user=other')).toBeNull();
    expect(safeAccountReturnPath('/sets/human-body')).toBe('/sets/human-body');
    expect(safeAccountReturnPath('/s/k7m2qx9a')).toBe('/s/k7m2qx9a');
    for (const path of [
      null,
      '//example.com',
      'https://example.com',
      '/sets/../account',
      '/sets/a?secret=x',
      '/sets/a#secret',
      '/sets/',
      '/s/2a',
      '/s/K7M2QX9A',
      '/s/k7m2qx9a?from=deck',
    ]) {
      expect(safeAccountReturnPath(path)).toBeNull();
    }
  });

  it('returns to deck creation, a private deck or its paste page without permitting arbitrary URL suffixes', () => {
    for (const path of [
      '/library/decks/new',
      '/library/decks/1',
      '/library/decks/9223372036854775807',
      '/library/decks/7/paste',
    ]) {
      expect(safeAccountReturnPath(path)).toBe(path);
    }
    for (const suffix of [
      '',
      '0',
      '-1',
      '1/../../account',
      '1?user=other',
      '1#secret',
      'new/other',
      'new/paste',
      '1/paste/other',
      '1/paste?text=private',
      '1%2Fother',
      '1'.repeat(130),
    ]) {
      expect(safeAccountReturnPath(`/library/decks/${suffix}`)).toBeNull();
    }
  });

  it('returns to the selected review topic or its explicit start route', () => {
    for (const path of ['/review/deck-1', '/review/set-9/start']) expect(safeAccountReturnPath(path)).toBe(path);
    for (const path of [
      '/review/set-0',
      '/review/deck-1/other',
      '/review/set-1/start/other',
      '/review/deck-1?next=2',
    ]) {
      expect(safeAccountReturnPath(path)).toBeNull();
    }
  });
});

it.each([
  '/library?shelf=saved&set=42&cardAfter=d17',
  '/library?shelf=saved&set=42&cardAfter=17',
  '/published?subject=Earth+Science&q=weather',
  '/published?subject=Earth+Science&subjectSearch=earth',
])('accepts the scoped workspace destination %s', (path) => {
  expect(safeAccountReturnPath(path)).toBe(path);
});

it.each([
  '/library?shelf=saved&set=42&set=43',
  '/library?shelf=saved&set=42&cardAfter=dx',
  '/library?shelf=saved&set=42&cardDue=1',
  '/library?shelf=mine&set=42',
  '/library?shelf=saved&set=9223372036854775808',
  '/published?view=list',
  '/published?subject=Biology&next=%2F%2Fexample.com',
  '/published?subject=Biology#fragment',
])('rejects unsupported workspace query values in %s', (path) => {
  expect(safeAccountReturnPath(path)).toBeNull();
});
