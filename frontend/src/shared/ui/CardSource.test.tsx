import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CardSource } from './CardSource';

function sourceLink(source: string) {
  render(<CardSource source={source} />);
  return screen.queryByRole('link');
}

describe('CardSource', () => {
  it.each([
    ['www.wikipedia.org', 'https://www.wikipedia.org'],
    ['http://example.com/notes', 'http://example.com/notes'],
    ['https://example.com/notes', 'https://example.com/notes'],
    ['WWW.Example.com', 'https://WWW.Example.com'],
  ])('links the web address %s', (source, address) => {
    const link = sourceLink(source);

    expect(link?.textContent).toBe(source);
    expect(link?.getAttribute('href')).toBe(address);
    expect(link?.getAttribute('target')).toBe('_blank');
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
  ])('puts the link on the name written before the address in %s', (source, name, address) => {
    const link = sourceLink(source);

    expect(link?.textContent).toBe(name);
    expect(link?.getAttribute('href')).toBe(address);
  });

  it('leaves sentence punctuation after an address out of the link', () => {
    expect(sourceLink('www.wikipedia.org.')?.getAttribute('href')).toBe('https://www.wikipedia.org');
  });

  it.each([
    ['Tingnan ang www.deped.gov.ph, pahina 3', 'www.deped.gov.ph', 'https://www.deped.gov.ph'],
    ['See (www.wikipedia.org) for more', 'www.wikipedia.org', 'https://www.wikipedia.org'],
    ['"https://example.com/a"', 'https://example.com/a', 'https://example.com/a'],
    ['www.example.com...', 'www.example.com', 'https://www.example.com'],
    ['https://a.example.com and https://b.example.com', 'https://a.example.com', 'https://a.example.com'],
    ['«www.example.com»', 'www.example.com', 'https://www.example.com'],
    ['bdo.com.ph: https://evil.example/login', 'https://evil.example/login', 'https://evil.example/login'],
  ])('shows all of %s and links only its first address', (source, linkText, address) => {
    const { container } = render(<CardSource source={source} />);
    const link = screen.getByRole('link');

    expect(container.textContent).toBe(`Source: ${source}`);
    expect(link.textContent).toBe(linkText);
    expect(link.getAttribute('href')).toBe(address);
  });

  it('keeps brackets that belong to the address and drops the one that closes the source', () => {
    const link = sourceLink('Wikipedia (https://en.wikipedia.org/wiki/Rizal_(disambiguation))');

    expect(link?.textContent).toBe('Wikipedia');
    expect(link?.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Rizal_(disambiguation)');
  });

  it.each([
    'Grade 6 Araling Panlipunan book, page 45',
    'javascript:alert(1)',
    'wikipedia',
    'Awww.ok',
    'www.wikipedia.org@evil.example',
    'Wikipedia: https://wikipedia.org@evil.example/login',
    'www..',
    'http://.',
    'https://[::1',
  ])('shows %s as plain text', (source) => {
    const { container } = render(<CardSource source={source} />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).toBe(`Source: ${source}`);
  });
});
