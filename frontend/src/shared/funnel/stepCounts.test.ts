import { beforeEach, describe, expect, it, vi } from 'vitest';

const REVIEWER_PAGE = '/sets/human-body';

/** Loads the module again, as opening or reloading a page does. Tab storage stays. */
async function loadPage(address: string) {
  vi.resetModules();
  const counts = { ...(await import('./stepCounts')), ...(await import('./linkSource')) };
  const { pathname, search } = new URL(address, 'https://revue.test');
  counts.noteLandingPage({ pathname, search });
  return counts;
}

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

function blockTabStorage() {
  const refuse = () => {
    throw new DOMException('Storage is blocked', 'SecurityError');
  };
  vi.stubGlobal('sessionStorage', { getItem: refuse, setItem: refuse, clear: () => {} });
}

describe('step counts', () => {
  const send = vi.fn<typeof fetch>();

  function sentSteps() {
    return send.mock.calls.map(([, request]) => (request!.body as URLSearchParams).toString());
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    send.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
  });

  it('counts a shared deck by its tag alone and forgets the reviewer seen before it', async () => {
    const earlier = await loadPage(`${REVIEWER_PAGE}?from=fb-bio`);
    earlier.noteReviewerShown('human-body', REVIEWER_PAGE);
    const counts = await loadPage('/s/k7m2qx9a');
    counts.noteVisitorSession(false);

    counts.noteSharedDeckShown('/s/k7m2qx9a');

    expect(sentSteps()).toEqual(['step=open&reviewer=&from=deck']);
    expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!)).toMatchObject({ tag: 'deck', reviewer: '' });
  });

  it('counts one open with its tag after the session check finds a signed-out visitor', async () => {
    const counts = await loadPage(`${REVIEWER_PAGE}?from=FB-Bio`);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);
    expect(send).not.toHaveBeenCalled();

    counts.noteVisitorSession(false);

    expect(sentSteps()).toEqual(['step=open&reviewer=human-body&from=fb-bio']);
    expect(send).toHaveBeenCalledWith(
      '/api/v1/step-counts',
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );
  });

  it('counts each step once in a tab, even after a reload', async () => {
    for (let load = 0; load < 2; load++) {
      const counts = await loadPage(REVIEWER_PAGE);
      counts.noteVisitorSession(false);
      counts.noteReviewerShown('human-body', REVIEWER_PAGE);
      counts.countTrialStart('human-body');
      counts.countTrialFinish('human-body');
    }

    expect(sentSteps()).toEqual([
      'step=open&reviewer=human-body&from=',
      'step=trial_start&reviewer=human-body&from=',
      'step=trial_finish&reviewer=human-body&from=',
    ]);
  });

  it('counts nothing for a signed-in learner', async () => {
    const counts = await loadPage(`${REVIEWER_PAGE}?from=fb-bio`);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);
    counts.noteVisitorSession(true);
    counts.countTrialStart('human-body');

    counts.noteVisitorSession(undefined);
    counts.noteVisitorSession(false);

    expect(send).not.toHaveBeenCalled();
  });

  it('counts an open after a reload when the session check never answered', async () => {
    const first = await loadPage(REVIEWER_PAGE);
    first.noteReviewerShown('human-body', REVIEWER_PAGE);

    const second = await loadPage(REVIEWER_PAGE);
    second.noteReviewerShown('human-body', REVIEWER_PAGE);
    second.noteVisitorSession(false);

    expect(sentSteps()).toEqual(['step=open&reviewer=human-body&from=']);
  });

  it('does not count a reviewer reached from another page as an open', async () => {
    const counts = await loadPage('/sets');
    counts.noteVisitorSession(false);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);

    expect(send).not.toHaveBeenCalled();
    expect(counts.signupSource()).toEqual({ reviewer: 'human-body' });
  });

  it.each(['/', '/sets'])('counts a tagged link to %s without a reviewer', async (path) => {
    const counts = await loadPage(`${path}?from=tiktok`);
    counts.noteVisitorSession(false);

    expect(sentSteps()).toEqual(['step=open&reviewer=&from=tiktok']);
  });

  it('waits until a page opened in a background tab is seen', async () => {
    setVisibility('hidden');
    const counts = await loadPage(REVIEWER_PAGE);
    counts.noteVisitorSession(false);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);
    expect(send).not.toHaveBeenCalled();

    setVisibility('visible');

    expect(sentSteps()).toEqual(['step=open&reviewer=human-body&from=']);
  });

  it('credits the newest tagged link, and a page without a tag keeps it', async () => {
    await loadPage('/sets/cells?from=fb-bio');
    await loadPage('/sets/cells?from=tiktok');
    const counts = await loadPage(REVIEWER_PAGE);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);

    expect(counts.signupSource()).toEqual({ from: 'tiktok', reviewer: 'human-body' });
  });

  it.each(['-fb', 'fb%20bio', 'x'.repeat(8000)])('sends an odd tag as unknown', async (tag) => {
    const counts = await loadPage(`/?from=${tag}`);

    expect(counts.signupSource()).toEqual({ from: 'unknown' });
  });

  it('still counts once and keeps the tag for a signup when storage is blocked', async () => {
    blockTabStorage();
    const counts = await loadPage(`${REVIEWER_PAGE}?from=fb-bio`);
    counts.noteVisitorSession(false);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);
    counts.noteReviewerShown('human-body', REVIEWER_PAGE);

    expect(send).toHaveBeenCalledOnce();
    expect(counts.signupSource()).toEqual({ from: 'fb-bio', reviewer: 'human-body' });
  });

  it('ignores a count that fails', async () => {
    send.mockRejectedValue(new TypeError('Failed to fetch'));
    const counts = await loadPage(REVIEWER_PAGE);
    counts.noteVisitorSession(false);

    expect(() => counts.noteReviewerShown('human-body', REVIEWER_PAGE)).not.toThrow();
    await Promise.resolve();
  });
});
