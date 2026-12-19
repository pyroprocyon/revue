import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CardSource } from './CardSource';

const NEW_TAB_NOTE = ' (opens in a new tab)';

function sourceLink(source: string) {
  render(<CardSource source={source} />);
  return screen.queryByRole('link');
}

function expectOpensInNewTab(link: HTMLElement | null) {
  expect(link?.getAttribute('target')).toBe('_blank');
  expect(link?.getAttribute('rel')).toBe('noreferrer');
  expect(link?.textContent).toContain(NEW_TAB_NOTE);
}

function withoutNote(element: HTMLElement | null) {
  return element?.textContent.replace(NEW_TAB_NOTE, '');
}

describe('CardSource', () => {
  it.each([
    ['www.wikipedia.org', 'https://www.wikipedia.org'],
    ['http://example.com/notes', 'http://example.com/notes'],
    ['https://example.com/notes', 'https://example.com/notes'],
    ['WWW.Example.com', 'https://WWW.Example.com'],
  ])('links the web address %s', (source, address) => {
    const link = sourceLink(source);

    expect(withoutNote(link)).toBe(source);
    expect(link?.getAttribute('href')).toBe(address);
    expectOpensInNewTab(link);
  });

  it.each([
    [
      'Philippine Revolution: https://example.com/revolution',
      'Philippine Revolution',
      'https://example.com/revolution',
    ],
    ['Wikipedia: www.wikipedia.org', 'Wikipedia', 'https://www.wikipedia.org'],
    ['Class notes http://example.com/notes', 'Class notes', 'http://example.com/notes'],
    ['Aklat ni Rizal\nhttps://example.com/rizal', 'Aklat ni Rizal', 'https://example.com/rizal'],
    ['A.P. 6 Module: https://example.com/module', 'A.P. 6 Module', 'https://example.com/module'],
    ['"Noli Me Tangere" ni Rizal: https://example.com/noli', '"Noli Me Tangere" ni Rizal', 'https://example.com/noli'],
    ['"Noli Me Tangere": https://example.com/noli', '"Noli Me Tangere"', 'https://example.com/noli'],
    ['(2019) DepEd Module: https://example.com/module', '(2019) DepEd Module', 'https://example.com/module'],
    ['[PDF] Module: https://example.com/module.pdf', '[PDF] Module', 'https://example.com/module.pdf'],
    ['📘 Notes: https://example.com/notes', '📘 Notes', 'https://example.com/notes'],
    ['Wikipedia,www.wikipedia.org', 'Wikipedia', 'https://www.wikipedia.org'],
    ['DepEd—www.deped.gov.ph', 'DepEd', 'https://www.deped.gov.ph'],
    ['“Noli Me Tangere”: https://example.com/noli', '“Noli Me Tangere”', 'https://example.com/noli'],
    ['Rizal’s notes: https://example.com/notes', 'Rizal’s notes', 'https://example.com/notes'],
  ])('puts the link on the name written before the address in %s', (source, name, address) => {
    const link = sourceLink(source);

    expect(withoutNote(link)).toBe(name);
    expect(link?.getAttribute('href')).toBe(address);
    expectOpensInNewTab(link);
  });

  it('leaves sentence punctuation after an address out of the link', () => {
    expect(sourceLink('www.wikipedia.org.')?.getAttribute('href')).toBe('https://www.wikipedia.org');
  });

  it.each([
    ['Tingnan ang www.deped.gov.ph, pahina 3', 'www.deped.gov.ph', 'https://www.deped.gov.ph'],
    ['See (www.wikipedia.org) for more', 'www.wikipedia.org', 'https://www.wikipedia.org'],
    ['(see https://example.com/a).', 'https://example.com/a', 'https://example.com/a'],
    ['"https://example.com/a"', 'https://example.com/a', 'https://example.com/a'],
    ['<https://example.com>', 'https://example.com', 'https://example.com'],
    ['«www.example.com»', 'www.example.com', 'https://www.example.com'],
    ['{www.example.com}', 'www.example.com', 'https://www.example.com'],
    ['"Tingnan https://example.com"', 'https://example.com', 'https://example.com'],
    ['“Tingnan https://example.com”', 'https://example.com', 'https://example.com'],
    ['«Tingnan https://example.com»', 'https://example.com', 'https://example.com'],
    ['www.example.com，', 'www.example.com', 'https://www.example.com'],
    ['www.example.com、', 'www.example.com', 'https://www.example.com'],
    ['www.example.com...', 'www.example.com', 'https://www.example.com'],
    ['https://a.example.com and https://b.example.com', 'https://a.example.com', 'https://a.example.com'],
    ['http://localhost https://example.com', 'https://example.com', 'https://example.com'],
    ['bdo.com.ph: https://evil.example/login', 'https://evil.example/login', 'https://evil.example/login'],
    ['bdo。com: https://evil.example/login', 'https://evil.example/login', 'https://evil.example/login'],
  ])('shows all of %s and links only its first web address', (source, linkText, address) => {
    const { container } = render(<CardSource source={source} />);
    const link = screen.getByRole('link');

    expect(withoutNote(container)).toBe(`Source: ${source}`);
    expect(withoutNote(link)).toBe(linkText);
    expect(link.getAttribute('href')).toBe(address);
    expectOpensInNewTab(link);
  });

  it('keeps brackets that belong to the address and drops the one that closes the source', () => {
    const link = sourceLink('Wikipedia (https://en.wikipedia.org/wiki/Rizal_(disambiguation))');

    expect(withoutNote(link)).toBe('Wikipedia');
    expect(link?.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Rizal_(disambiguation)');
  });

  it.each([
    'Grade 6 Araling Panlipunan book, page 45',
    'javascript:alert(1)',
    'wikipedia',
    'Awww.ok',
    'www.wikipedia.org@evil.example',
    'Wikipedia: https://wikipedia.org@evil.example/login',
    'ftp://www.example.com/file',
    'mailto:me@www.example.com',
    'bdo.www.evil.example',
    'éwww.example.com',
    'www.example.com,www.other.com',
    'http://2130706433/',
    'http://127.0.0.1/notes',
    'http://localhost:5173/notes',
    'www..',
    'http://.',
    'https://[::1',
  ])('shows %s as plain text', (source) => {
    const { container } = render(<CardSource source={source} />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).toBe(`Source: ${source}`);
  });
});
