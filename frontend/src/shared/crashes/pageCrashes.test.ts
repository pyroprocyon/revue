import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_BUILD_META } from '../http/appBuild';

const BUILD = '0123456789abcdef';

/** Loads the module again, as opening or reloading a page does. */
async function loadPage() {
  vi.resetModules();
  return import('./pageCrashes');
}

describe('page crashes', () => {
  const send = vi.fn<typeof fetch>();

  function sentReports() {
    return send.mock.calls.map(([, request]) => (request!.body as URLSearchParams).toString());
  }

  beforeEach(() => {
    send.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
    const tag = document.createElement('meta');
    tag.name = APP_BUILD_META;
    tag.content = BUILD;
    document.head.append(tag);
  });

  afterEach(() => {
    document.querySelector(`meta[name="${APP_BUILD_META}"]`)?.remove();
  });

  it.each([
    ['/', 'home'],
    ['/today', 'today'],
    ['/library/decks/new', 'newDeck'],
    ['/library/decks/8412', 'deck'],
    ['/review/deck-8412/start', 'startTopic'],
    ['/sets/human-body/try', 'trial'],
    ['/no-such-page/8412', 'notFound'],
  ])('reports %s only as %s and its build', async (address, page) => {
    const { countPageCrash } = await loadPage();
    countPageCrash(address);

    expect(sentReports()).toEqual([`page=${page}&build=${BUILD}`]);
    expect(send).toHaveBeenCalledWith(
      '/api/v1/page-crashes',
      expect.objectContaining({ method: 'POST', credentials: 'omit', keepalive: true }),
    );
  });

  it('sends one report per page load, even when the first one fails', async () => {
    send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const firstLoad = await loadPage();
    firstLoad.countPageCrash('/today');
    firstLoad.countPageCrash('/library');
    const secondLoad = await loadPage();
    secondLoad.countPageCrash('/library');

    expect(sentReports()).toEqual([`page=today&build=${BUILD}`, `page=library&build=${BUILD}`]);
  });

  it('sends nothing from a page without a build, as in development', async () => {
    document.querySelector(`meta[name="${APP_BUILD_META}"]`)!.remove();
    const { countPageCrash } = await loadPage();
    countPageCrash('/today');

    expect(send).not.toHaveBeenCalled();
  });
});
