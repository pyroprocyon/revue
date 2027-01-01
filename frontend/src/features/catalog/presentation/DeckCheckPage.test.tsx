import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { CheckedDeck, DeckChecks } from '../application/deckCheck';
import { DeckCheckPage } from './DeckCheckPage';

const paused: CheckedDeck = {
  title: 'Cell Biology midterms',
  sharer: 'mika_bio2a',
  link: 'PAUSED',
  leftOn: false,
  savedBy: 12,
  reports: { INSULTS: 2, FAKE: 1 },
  changedAfterReports: false,
  endsSharing: true,
  source: null,
  version: 'v1',
  cards: [
    { question: 'Powerhouse of the cell?', answer: 'Mitochondria', explanation: 'It makes ATP.', memoryHook: null },
  ],
};

function openCheck(read: CheckedDeck | null, decide: DeckChecks['decide'] = vi.fn(), hash = '#secret') {
  const checks = { read: vi.fn<DeckChecks['read']>().mockResolvedValue(read), decide };
  let address = '';
  let open: (path: string) => void = () => undefined;
  function Address() {
    const { pathname, hash: shown } = useLocation();
    address = pathname + shown;
    const navigate = useNavigate();
    open = (path) => void navigate(path);
    return null;
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/check-deck${hash}`]}>
        <DeckCheckPage checks={checks} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { checks, address: () => address, open: (path: string) => open(path) };
}

describe('Checking a shared deck', () => {
  it('shows the whole deck and its reports, and takes the secret out of the address', async () => {
    const { checks, address } = openCheck(paused);

    expect(await screen.findByRole('heading', { name: 'Cell Biology midterms' })).toBeDefined();
    expect(checks.read).toHaveBeenCalledWith('secret');
    expect(address()).toBe('/check-deck');
    expect(screen.getByText('Link is off · 3 people reported it')).toBeDefined();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '2 Insults or exposes someone',
      '1 Fake news or a scam',
      'Powerhouse of the cell?MitochondriaExplanationIt makes ATP.',
    ]);
    expect(
      screen.getByText(
        'If you keep it off, its copies can’t be shared either, and mika_bio2a can’t share decks any more.',
      ),
    ).toBeDefined();
  });

  it('decides about the version on screen', async () => {
    const decide = vi.fn<DeckChecks['decide']>().mockResolvedValue({ ...paused, link: 'KEPT_OFF' });
    openCheck(paused, decide);

    fireEvent.click(await screen.findByRole('button', { name: 'Keep it off' }));

    expect(await screen.findByRole('heading', { name: 'The link stays off' })).toBeDefined();
    expect(screen.getByText(/^Its 12 copies can’t be shared either\./)).toBeDefined();
    expect(decide).toHaveBeenCalledWith('secret', 'v1', false);
  });

  it('does not say that a link stays off when it was on until now', async () => {
    openCheck(
      { ...paused, link: 'ON' },
      vi.fn<DeckChecks['decide']>().mockResolvedValue({ ...paused, link: 'KEPT_OFF' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Turn it off' }));

    expect(await screen.findByRole('heading', { name: 'The link is off now' })).toBeDefined();
  });

  it.each([
    ['ON', 'ON', 'Leave it on', 'The link stays on', /^More reports can’t turn it off/],
    ['OFF', 'OFF', 'Allow sharing', 'The deck can be shared', /^The link is still off/],
  ] as const)('says what is true after the deck was allowed: %s', async (link, after, button, title, text) => {
    openCheck(
      { ...paused, link },
      vi.fn<DeckChecks['decide']>().mockResolvedValue({ ...paused, link: after, leftOn: true }),
    );
    fireEvent.click(await screen.findByRole('button', { name: button }));

    expect(await screen.findByRole('heading', { name: title })).toBeDefined();
    expect(screen.getByText(text)).toBeDefined();
  });

  it('shows the deck again when the same link is opened in the same tab after a decision', async () => {
    const { checks, open } = openCheck(
      paused,
      vi.fn<DeckChecks['decide']>().mockResolvedValue({ ...paused, link: 'KEPT_OFF' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Keep it off' }));
    await screen.findByRole('heading', { name: 'The link stays off' });
    checks.read.mockResolvedValue({ ...paused, link: 'KEPT_OFF' });
    act(() => open('/check-deck#secret'));

    expect(await screen.findByRole('button', { name: 'Turn it back on' })).toBeDefined();
    expect(checks.read).toHaveBeenCalledTimes(2);
  });

  it('shows the new cards when the deck changed, and decides only after another press', async () => {
    const decide = vi
      .fn<DeckChecks['decide']>()
      .mockResolvedValueOnce('changed')
      .mockResolvedValueOnce({ ...paused, version: 'v2', link: 'ON' });
    const { checks } = openCheck(paused, decide);
    checks.read.mockResolvedValue({ ...paused, version: 'v2', title: 'Changed deck' });
    // The first read already answered v1 when this press lands.
    fireEvent.click(await screen.findByRole('button', { name: 'Turn it back on' }));

    expect(await screen.findByText('The deck changed while you were reading.')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Changed deck' })).toBeDefined();
    expect(screen.getByText(/^If you keep it off, its copies can’t be shared either/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Turn it back on' }));

    expect(await screen.findByRole('heading', { name: 'The link is on again' })).toBeDefined();
    expect(decide).toHaveBeenLastCalledWith('secret', 'v2', true);
  });

  it('keeps the deck on screen when a choice could not be confirmed', async () => {
    openCheck(paused, vi.fn<DeckChecks['decide']>().mockRejectedValue(new TypeError('Offline')));

    fireEvent.click(await screen.findByRole('button', { name: 'Keep it off' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn’t confirm your choice/);
    expect(screen.getByRole('button', { name: 'Keep it off' })).toBeDefined();
  });

  it.each([
    ['KEPT_OFF', false, 'Link is off · You kept it off', ['Turn it back on']],
    ['ON', true, 'Link is on · You left it on', ['Turn it off']],
    ['ON', false, 'Link is on · 3 people reported it', ['Turn it off', 'Leave it on']],
    ['PAUSED', true, 'Link is off · 3 people reported it', ['Keep it off', 'Turn it back on']],
    ['OFF', false, 'Link is off · 3 people reported it', ['Keep it off', 'Allow sharing']],
    ['OFF', true, 'Link is off · 3 people reported it', ['Keep it off']],
  ] as const)(
    'says what is true and offers only what changes it: %s, left on %s',
    async (link, leftOn, text, names) => {
      openCheck({ ...paused, link, leftOn });

      expect(await screen.findByText(text)).toBeDefined();
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(names);
    },
  );

  it('says when the link ended, or when a reload lost it', async () => {
    openCheck(null);
    expect(await screen.findByRole('heading', { name: 'This check link no longer works' })).toBeDefined();

    const { checks } = openCheck(null, vi.fn(), '');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Open the email’s link again' })).toBeDefined());
    expect(checks.read).not.toHaveBeenCalled();
  });
});
