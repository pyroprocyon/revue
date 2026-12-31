import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import type { DeckLink } from '../application/sharedDeck';

const CODE = 'k7m2qx9a';
const LINK_PATH = '/api/v1/decks/7/link';
const ADDRESS = `${window.location.origin}/s/${CODE}`;
const neverShared: DeckLink = {
  code: null,
  on: false,
  takenDown: false,
  showsTest: true,
  nextTest: { date: '2027-01-12', type: 'EXAM' },
};
const shared: DeckLink = { ...neverShared, code: CODE, on: true };

async function openSheet(
  link: DeckLink,
  {
    cardCount = 48,
    save = undefined as (() => Promise<Response>) | undefined,
    read = undefined as (() => Promise<Response>) | undefined,
    answerIsLost = false,
  } = {},
) {
  let opened = false;
  let stored = link;
  const saves: unknown[] = [];
  const deck = { id: '7', title: 'Cell Biology', cardCount, archived: false };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
      if (path === '/api/v1/me') return jsonResponse(200, { username: 'mika' });
      if (path === '/api/v1/auth/csrf')
        return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'mika' });
      if (path === '/api/v1/decks')
        return jsonResponse(200, { items: [deck], undoableDeletions: [], serverTime: new Date().toISOString() });
      if (path.startsWith('/api/v1/decks/7/cards'))
        return jsonResponse(200, {
          deck,
          progress: { dueCards: 0, newCards: cardCount, newCardsLeftToday: 10, nextReviewDate: null },
          items: [],
          dueCardIds: [],
          nextCursor: null,
        });
      if (path === LINK_PATH && init?.method === 'PUT') {
        saves.push(requestBodyJson(init));
        const saved = { ...stored, ...(requestBodyJson(init) as Pick<DeckLink, 'on' | 'showsTest'>), code: CODE };
        if (save) return save();
        stored = saved;
        if (answerIsLost) throw new TypeError('Offline');
      }
      if (path === LINK_PATH && opened && read) return read();
      if (path === LINK_PATH) {
        opened = true;
        return jsonResponse(200, stored);
      }
      return jsonResponse(404);
    }),
  );
  renderApp('/library/decks/7');
  const opener = await screen.findByRole('button', { name: 'Share deck' });
  fireEvent.click(opener);
  await waitFor(() => expect(screen.queryByText('Loading the link…')).toBeNull());
  return { saves, opener, sheet: within(screen.getByRole('dialog')) };
}

function stubShare(share: () => Promise<void>) {
  const spy = vi.fn(share);
  Object.defineProperty(navigator, 'share', { value: spy, configurable: true });
  return spy;
}

describe('Send to your class', () => {
  beforeEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('shows what the class will see before anything is public', async () => {
    const { saves, sheet } = await openSheet(neverShared);

    expect(sheet.getByText('48 cards from mika. Try 5 free, no account needed.')).toBeDefined();
    expect(sheet.getByText(/^By sending it, you confirm/).textContent).toContain('your username, mika.');
    expect(sheet.getByRole('switch', { name: 'Show the exam date' }).getAttribute('aria-checked')).toBe('true');
    expect(sheet.getByText('Next test: Tue, Jan 12. Its name stays private.')).toBeDefined();
    expect(sheet.queryByRole('button', { name: 'Turn off link' })).toBeNull();
    expect(saves).toEqual([]);
  });

  it('turns the link on and opens the share sheet with one press', async () => {
    const share = stubShare(() => Promise.resolve());
    const { saves, sheet } = await openSheet(neverShared);

    fireEvent.click(sheet.getByRole('switch', { name: 'Show the exam date' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Cell Biology', url: ADDRESS }));
    expect(saves).toEqual([{ on: true, showsTest: false }]);
    expect(sheet.getByText('Your link is on')).toBeDefined();
  });

  it('keeps the link on when the phone refuses the share sheet, so a second press can share it', async () => {
    const share = stubShare(() => Promise.reject(new DOMException('No tap', 'NotAllowedError')));
    const { saves, sheet } = await openSheet(neverShared);

    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));
    expect(await sheet.findByText('Your link is on')).toBeDefined();
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(saves).toHaveLength(1);
  });

  it('shares nothing when the link could not be turned on', async () => {
    const share = stubShare(() => Promise.resolve());
    const { sheet } = await openSheet(neverShared, { save: () => Promise.reject(new TypeError('Offline')) });

    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));

    expect((await sheet.findByRole('alert')).textContent).toBe(
      'Couldn’t turn on the link. Check your connection and try again.',
    );
    expect(share).not.toHaveBeenCalled();
    expect(sheet.queryByText('Your link is on')).toBeNull();
  });

  it('shows the link as on when only the answer was lost, so the date can still be hidden', async () => {
    const share = stubShare(() => Promise.resolve());
    const { saves, sheet } = await openSheet(neverShared, { answerIsLost: true });

    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));
    expect(await sheet.findByText('Your link is on')).toBeDefined();
    expect(sheet.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    fireEvent.click(sheet.getByRole('switch', { name: 'Show the exam date' }));

    await waitFor(() => expect(saves.at(-1)).toEqual({ on: true, showsTest: false }));
  });

  it('claims nothing about the link when it can’t be read after a failed save', async () => {
    const offline = () => Promise.reject(new TypeError('Offline'));
    const { sheet } = await openSheet(neverShared, { save: offline, read: offline });

    fireEvent.click(sheet.getByRole('button', { name: 'Copy link' }));

    expect(await screen.findByText('Revue couldn’t check whether your link is on.')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/^Couldn’t turn on/)).toBeNull();
  });

  it('starts the first copy during the press, because Safari refuses a later one', async () => {
    const copied: Promise<Blob>[] = [];
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(data: Record<string, Promise<Blob>>) {
          copied.push(data['text/plain']);
        }
      },
    );
    Object.defineProperty(navigator, 'clipboard', {
      value: { write: () => copied[0].then(() => undefined) },
      configurable: true,
    });
    const { sheet } = await openSheet(neverShared);

    fireEvent.click(sheet.getByRole('button', { name: 'Copy link' }));
    expect(copied).toHaveLength(1);

    expect(await sheet.findByText('Link copied.')).toBeDefined();
    expect((await copied[0]).size).toBe(ADDRESS.length);
  });

  it('shows the link when the browser cannot copy it', async () => {
    const { sheet } = await openSheet(shared);

    fireEvent.click(sheet.getByRole('button', { name: 'Copy link' }));

    expect(await sheet.findByText(`Couldn’t copy the link. Here it is: ${ADDRESS}`)).toBeDefined();
  });

  it('saves the date switch at once while the link is on', async () => {
    const { saves, sheet } = await openSheet(shared);

    fireEvent.click(sheet.getByRole('switch', { name: 'Show the exam date' }));

    await waitFor(() => expect(saves).toEqual([{ on: true, showsTest: false }]));
    expect(sheet.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the date private when the deck had no test while the link was turned on', async () => {
    stubShare(() => Promise.resolve());
    const { saves, sheet } = await openSheet({ ...neverShared, nextTest: null });
    expect(sheet.queryByRole('switch')).toBeNull();

    fireEvent.click(sheet.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(saves).toEqual([{ on: true, showsTest: false }]));
  });

  it('asks before turning the link off, then says it is off', async () => {
    const { saves, sheet, opener } = await openSheet(shared);

    fireEvent.click(sheet.getByRole('button', { name: 'Turn off link' }));
    const confirmation = within(await screen.findByRole('dialog', { name: 'Turn off link?' }));
    expect(saves).toEqual([]);
    fireEvent.click(confirmation.getByRole('button', { name: 'Turn off' }));

    expect(await screen.findByText('Link turned off.')).toBeDefined();
    expect(saves).toEqual([{ on: false, showsTest: true }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('goes back to the link from Keep', async () => {
    const { saves, sheet } = await openSheet(shared);

    fireEvent.click(sheet.getByRole('button', { name: 'Turn off link' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));

    expect(await screen.findByRole('dialog', { name: 'Send to your class' })).toBeDefined();
    expect(saves).toEqual([]);
  });

  it('explains a link that Revue took down', async () => {
    const { sheet } = await openSheet({ ...shared, on: false, takenDown: true });

    expect(sheet.getByText(/^Revue turned this link off after a report/)).toBeDefined();
    expect(sheet.queryByRole('button', { name: /Copy link|Share/ })).toBeNull();
    expect(sheet.getByRole('link', { name: 'Contact support' })).toBeDefined();
  });
});
