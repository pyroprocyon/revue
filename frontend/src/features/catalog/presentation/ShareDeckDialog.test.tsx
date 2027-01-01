import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import type { DeckLink, LinkSign } from '../application/sharedDeck';

const CODE = 'k7m2qx9a';
const LINK_PATH = '/api/v1/decks/7/link';
const ADDRESS = `${window.location.origin}/s/${CODE}`;
const neverShared: DeckLink = {
  code: null,
  on: false,
  blocked: null,
  blockedWord: null,
  wrongAnswerReports: 0,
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
    linkSign = null as LinkSign,
  } = {},
) {
  let opened = false;
  let stored = link;
  const saves: unknown[] = [];
  const renames: unknown[] = [];
  const seen = vi.fn();
  let deck = { id: '7', title: 'Cell Biology', cardCount, archived: false };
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
          linkSign,
        });
      if (path === `${LINK_PATH}/reports/seen`) {
        seen();
        return new Response(null, { status: 204 });
      }
      if (path === '/api/v1/decks/7/rename') {
        const rename = requestBodyJson(init) as { title: string };
        renames.push(rename);
        deck = { ...deck, title: rename.title };
        stored = { ...stored, blockedWord: null };
        return jsonResponse(200, deck);
      }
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
  const opener = await screen.findByRole('button', { name: /^Share deck/ });
  fireEvent.click(opener);
  await waitFor(() => expect(screen.queryByText('Loading the link…')).toBeNull());
  return { saves, renames, seen, opener, sheet: within(screen.getByRole('dialog')) };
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

    const cover = within(sheet.getByRole('region', { name: 'Preview' }));
    for (const words of ['Cell Biology', 'From mika · 48 cards']) {
      expect(cover.getByText(words)).toBeDefined();
    }
    expect(sheet.getByText('This is what they’ll open')).toBeDefined();
    expect(
      sheet.getByText(
        /^Anyone with the link can open this deck\. By sending it, you confirm that the cards are yours to share/,
      ),
    ).toBeDefined();
    expect(sheet.getByRole('switch', { name: 'Show the exam date' }).getAttribute('aria-checked')).toBe('true');
    expect(sheet.getByText('Next exam: Tue, Jan 12. Its name stays private.')).toBeDefined();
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
    expect(opener.getAttribute('aria-label'), 'the green dot is gone').toBe('Share deck');
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('goes back to the link from Keep', async () => {
    const { saves, sheet } = await openSheet(shared);

    fireEvent.click(sheet.getByRole('button', { name: 'Turn off link' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));

    expect(await screen.findByRole('dialog', { name: 'Send to your class' })).toBeDefined();
    expect(saves).toEqual([]);
  });

  it('lets the owner turn off the link of a deck that lost its last card', async () => {
    const { sheet, opener } = await openSheet(
      { ...shared, on: true, nextTest: null },
      { cardCount: 0, linkSign: 'ON' },
    );
    const shareFocused = vi.fn();
    opener.addEventListener('focus', shareFocused);
    expect(screen.getByRole('button', { name: 'Deck settings', hidden: true })).toBeDefined();
    fireEvent.click(sheet.getByRole('button', { name: 'Turn off link' }));
    const turnOff = await screen.findByRole('button', { name: 'Turn off' });
    // In a browser the next frame can come before the refreshed deck removes Share.
    vi.stubGlobal('requestAnimationFrame', (runFrame: FrameRequestCallback) => {
      runFrame(0);
      return 0;
    });
    fireEvent.click(turnOff);

    expect(await screen.findByText('Link turned off.')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Share deck/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Cards' })));
    expect(shareFocused, 'Share is about to leave the page').not.toHaveBeenCalled();
  });

  it('says that a link which was on before is the same one for everyone who has it', async () => {
    const { sheet } = await openSheet({ ...shared, on: false });

    expect(sheet.getByText('Your link is off')).toBeDefined();
    expect(sheet.getByText(/^Sending it turns the same link on again, for anyone who has it\./)).toBeDefined();
  });

  it.each([
    ['BEING_CHECKED', 'Revue is checking this deck', false],
    ['KEPT_OFF', 'Revue turned this link off', true],
    ['ORIGINAL_KEPT_OFF', 'This copy can’t be shared', true],
    ['SHARING_ENDED', 'You can’t share decks any more', true],
  ] as const)('explains a link that the owner can’t turn on: %s', async (blocked, title, canAsk) => {
    const { sheet, seen } = await openSheet({ ...shared, on: false, blocked, wrongAnswerReports: 2 });

    expect(sheet.getByRole('heading', { name: title })).toBeDefined();
    expect(sheet.queryByRole('button', { name: /Copy link|Share/ })).toBeNull();
    expect(Boolean(sheet.queryByRole('link', { name: 'Contact support' }))).toBe(canAsk);
    expect(seen, 'reports that the sheet does not show stay news').not.toHaveBeenCalled();
  });

  it('renames a deck whose name can’t be shared, then comes back to send it', async () => {
    const { sheet, renames } = await openSheet({ ...neverShared, blockedWord: 'Bobo' });
    expect(sheet.getByText(/Shared decks can’t have “Bobo” in their name\./)).toBeDefined();
    expect(sheet.queryByRole('button', { name: /Copy link|Share/ })).toBeNull();

    fireEvent.click(sheet.getByRole('button', { name: 'Rename deck' }));
    const form = within(await screen.findByRole('dialog', { name: 'Rename deck' }));
    fireEvent.input(form.getByRole('textbox', { name: 'Name' }), { target: { value: 'Cell Biology finals' } });
    fireEvent.click(form.getByRole('button', { name: 'Save name' }));

    const sheetAgain = within(await screen.findByRole('dialog', { name: 'Send to your class' }));
    expect(await sheetAgain.findByRole('button', { name: 'Copy link' })).toBeDefined();
    expect(renames).toEqual([{ title: 'Cell Biology finals', expectedTitle: 'Cell Biology' }]);
  });

  it('asks for another name when the deck was renamed elsewhere meanwhile', async () => {
    const { sheet } = await openSheet(neverShared, {
      save: async () => jsonResponse(409, { reason: 'NAME_NOT_SHAREABLE', blockedWord: 'Bobo' }),
      read: async () => jsonResponse(200, { ...neverShared, blockedWord: 'Bobo' }),
    });

    fireEvent.click(sheet.getByRole('button', { name: 'Copy link' }));

    expect(await sheet.findByText(/^Shared decks can’t have “/)).toBeDefined();
    expect(sheet.queryByRole('alert')).toBeNull();
  });

  it('shows reports of wrong answers once, and keeps the link on', async () => {
    const { sheet, seen } = await openSheet({ ...shared, wrongAnswerReports: 2 }, { linkSign: 'NEWS' });

    expect(sheet.getByText('2 people reported wrong answers.')).toBeDefined();
    expect(sheet.getByText('Your link is on')).toBeDefined();
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('button', { name: 'Share deck. The link is on.' })).toBeDefined();
  });
});
