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

  it('puts the link on the name written before the address', () => {
    const link = sourceLink('Philippine Revolution: https://example.com/revolution');

    expect(link?.textContent).toBe('Philippine Revolution');
    expect(link?.getAttribute('href')).toBe('https://example.com/revolution');
  });

  it('leaves sentence punctuation after an address out of the link', () => {
    expect(sourceLink('www.wikipedia.org.')?.getAttribute('href')).toBe('https://www.wikipedia.org');
  });

  it.each(['Grade 6 Araling Panlipunan book, page 45', 'javascript:alert(1)', 'wikipedia', 'Awww.ok'])(
    'shows %s as plain text',
    (source) => {
      expect(sourceLink(source)).toBeNull();
      expect(screen.getByText(source, { exact: false })).toBeDefined();
    },
  );
});
