import { createMemoryHistory } from 'history';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PAGE_BUILD = 'aaaaaaaaaaaaaaaa';
const SERVER_BUILD = 'bbbbbbbbbbbbbbbb';
let now = 0;
let visibility: DocumentVisibilityState = 'visible';
const stopWatching: (() => void)[] = [];

async function openPage(path = '/today') {
  vi.resetModules();
  const [{ watchForAppUpdates }, build, requests, { toast }, { holdUnsavedWork }] = await Promise.all([
    import('./appUpdate'),
    import('../http/appBuild'),
    import('../http/sameOriginRequest'),
    import('../ui/toast'),
    import('./unsavedWork'),
  ]);
  const history = createMemoryHistory({ initialEntries: [path] });
  const reload = vi.fn();
  stopWatching.push(watchForAppUpdates(history, reload));
  const answer = (server?: string) =>
    build.noteServerBuild(new Response(null, server ? { headers: { [build.APP_BUILD_HEADER]: server } } : {}));
  return { history, reload, answer, requests, toast, holdUnsavedWork };
}

function touch() {
  window.dispatchEvent(new Event('pointerdown'));
}

function show(at: number) {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  now = at;
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('app updates', () => {
  beforeEach(() => {
    now = 0;
    visibility = 'visible';
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(Document.prototype, 'visibilityState', 'get').mockImplementation(() => visibility);
    const tag = document.createElement('meta');
    tag.name = 'revue-build';
    tag.content = PAGE_BUILD;
    document.head.append(tag);
  });

  afterEach(() => {
    stopWatching.splice(0).forEach((stop) => stop());
    document.head.querySelector('meta[name="revue-build"]')?.remove();
    document.body.replaceChildren();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads the server build when the learner moves to another page', async () => {
    const { history, reload, answer } = await openPage();
    touch();
    answer(SERVER_BUILD);
    history.push('/today?view=all');
    expect(reload).not.toHaveBeenCalled();

    history.push('/library');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads the server build when the page the learner just moved to reveals it', async () => {
    const { history, reload, answer } = await openPage();
    touch();
    history.push('/library');
    expect(reload).not.toHaveBeenCalled();
    now = 2_000;

    answer(SERVER_BUILD);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the page while a message shows or a write is being sent', async () => {
    const { history, reload, answer, requests, toast } = await openPage();
    touch();
    answer(SERVER_BUILD);
    const message = toast.show({ tone: 'success', title: 'Deck deleted' });
    history.push('/library');
    message.dismiss();
    let answerWrite!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string) =>
        path === '/api/v1/auth/csrf'
          ? Promise.resolve(Response.json({ token: 'token', headerName: 'X-XSRF-TOKEN' }))
          : new Promise<Response>((resolve) => {
              answerWrite = resolve;
            }),
      ),
    );
    const write = requests.sameOriginWrite('/api/v1/decks', { method: 'POST' }, null);
    await vi.waitFor(() => expect(answerWrite).toBeDefined(), { timeout: 20_000 });
    history.push('/account');
    expect(reload).not.toHaveBeenCalled();

    answerWrite(new Response());
    await write;
    history.push('/today');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads the server build just after the app is shown again, before the learner touches it', async () => {
    const { reload, answer } = await openPage();
    show(60_000);
    now = 61_000;

    answer(SERVER_BUILD);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads a server build it learned about while hidden as soon as the app is shown again', async () => {
    const { reload, answer } = await openPage();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    answer(SERVER_BUILD);
    expect(reload).not.toHaveBeenCalled();

    show(60_000);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a page the learner touched before leaving the app, until they move to another page', async () => {
    const { history, reload, answer } = await openPage('/sets/watawat-at-lupang-hinirang/try');
    touch();
    show(60_000);

    answer(SERVER_BUILD);
    expect(reload).not.toHaveBeenCalled();

    history.push('/sets/watawat-at-lupang-hinirang');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a page that holds unsaved work, on return and when the learner moves to another page', async () => {
    const { history, reload, answer, holdUnsavedWork } = await openPage('/library/decks/7/paste');
    let unsaved = true;
    holdUnsavedWork(() => unsaved);
    show(60_000);
    answer(SERVER_BUILD);
    history.push('/library');
    expect(reload).not.toHaveBeenCalled();

    unsaved = false;
    history.push('/today');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the learner touched it', '/today', () => touch()],
    ['a review is open', '/Review/deck-1/start', () => {}],
    [
      'text was typed',
      '/library',
      () => document.body.append(Object.assign(document.createElement('textarea'), { value: 'Mito' })),
    ],
    ['more than 10 seconds passed', '/today', () => (now = 70_001)],
  ])('waits for another page when the app was shown again but %s', async (_, path, after) => {
    const { reload, answer } = await openPage(path);
    show(60_000);
    after();

    answer(SERVER_BUILD);

    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads once for a server build within ten minutes, so pages from an old server do not loop', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const first = await openPage();
    touch();
    first.answer(SERVER_BUILD);
    first.history.push('/library');
    expect(first.reload).toHaveBeenCalledTimes(1);

    const reloaded = await openPage('/library');
    reloaded.answer(SERVER_BUILD);
    reloaded.history.push('/today');
    expect(reloaded.reload).not.toHaveBeenCalled();

    vi.spyOn(Date, 'now').mockReturnValue(1_000_000 + 10 * 60_000);
    reloaded.history.push('/account');
    expect(reloaded.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads at most once into each build while an old and a new server both answer', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    let reloads = 0;
    for (const [pageBuild, serverBuild] of [
      [PAGE_BUILD, SERVER_BUILD],
      [SERVER_BUILD, PAGE_BUILD],
      [PAGE_BUILD, SERVER_BUILD],
      [SERVER_BUILD, PAGE_BUILD],
    ]) {
      document.head.querySelector('meta[name="revue-build"]')?.setAttribute('content', pageBuild);
      const page = await openPage();
      page.answer(serverBuild);
      reloads += page.reload.mock.calls.length;
      stopWatching.splice(0).forEach((stop) => stop());
    }

    expect(reloads).toBe(2);
  });

  it.each([
    ['text that is not JSON', 'aaaaaaaaaaaaaaaa 1000000'],
    ['a reload time ahead of the clock', JSON.stringify({ [SERVER_BUILD]: 1_000_000 + 60_000 })],
  ])('reloads once when the stored reload record holds %s', async (_, stored) => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    sessionStorage.setItem('revue.build-reload', stored);
    const { history, reload, answer } = await openPage();
    touch();
    answer(SERVER_BUILD);

    history.push('/library');
    history.push('/account');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the tap that led to a redirect, so the redirected page stays until the next move', async () => {
    const { history, reload, answer } = await openPage('/library/decks/x/paste');
    touch();
    history.replace('/library/decks/x');

    answer(SERVER_BUILD);
    expect(reload).not.toHaveBeenCalled();

    history.push('/library');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stays on the page while the browser is offline, and loads the server build on the next move online', async () => {
    const { history, reload, answer } = await openPage();
    touch();
    answer(SERVER_BUILD);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    history.push('/library');
    expect(reload).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    history.push('/today');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('treats unsaved work it cannot check as held, and still lets the router see the move', async () => {
    const { history, reload, answer, holdUnsavedWork } = await openPage();
    holdUnsavedWork(() => {
      throw new Error('draft store unavailable');
    });
    const routerSaw: string[] = [];
    history.listen(({ location }) => routerSaw.push(location.pathname));
    answer(SERVER_BUILD);

    history.push('/library');

    expect(reload).not.toHaveBeenCalled();
    expect(routerSaw).toEqual(['/library']);
  });

  it.each([
    ['names the page’s own build', PAGE_BUILD],
    ['names no build', undefined],
  ])('stays on the page when the server %s', async (_, server) => {
    const { history, reload, answer } = await openPage();

    answer(server);
    history.push('/library');

    expect(reload).not.toHaveBeenCalled();
  });
});
