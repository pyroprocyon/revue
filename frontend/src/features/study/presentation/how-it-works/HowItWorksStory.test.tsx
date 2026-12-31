import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { stubReducedMotion } from '../../../../test/reducedMotion';
import { jsonResponse, renderApp, stubFetch } from '../../../../test/renderApp';

const PATH = '/how-it-works';

beforeEach(() => {
  stubReducedMotion();
  stubFetch(404);
});

async function openStory(...screens: string[]) {
  const view = renderApp(['/help', PATH], screens.length ? { storyPath: ['opening', ...screens] } : undefined);
  await screen.findByRole('heading', { level: 1 });
  return view;
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function title() {
  return screen.getByRole('heading', { level: 1 }).textContent;
}

function themeShown() {
  return document.documentElement.dataset.theme;
}

describe('How it works', () => {
  it('lets a visitor earn an Ace, collect the rarest, then meet the Queen, the King, Jinx, Remi and Scout', async () => {
    await openStory();
    expect(title()).toBe('How rare can you go?');
    const steps: [button: string, title: string][] = [
      ['Try one', 'Try this one.'],
      ['Show answer', 'Did you know it?'],
      ['I knew it', '4 days later. Still know it?'],
      ['I still know it', '2 weeks later. Still know it?'],
      ['I still know it', 'You earned a card.'],
      ['Turn it over', 'It’s an Ace.'],
      ['Collect more', 'Collect more Aces.'],
      ['See them all', 'Collect more Aces.'],
      ['Who’s next?', 'Think you can get both?'],
      ['Meet three more', 'Your turn.'],
    ];
    for (const [button, nextTitle] of steps) {
      press(button);
      await waitFor(() => expect(title()).toBe(nextTitle));
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    }
    expect(screen.getByText('Miss a question, get it right another day, and you catch him.')).toBeDefined();
    const cast = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(cast).toEqual(['Jinx the Joker', 'Remi', 'Scout']);
    expect(document.querySelectorAll('.story-joker > .ace-character, .story-remi > .ace-character')).toHaveLength(2);
    expect(screen.getByText('Plus').closest('p')?.textContent).toBe('Coming soon with Plus, a paid plan');
    expect(screen.getByRole('link', { name: 'Browse reviewers' }).getAttribute('href')).toBe('/sets');
  });

  it('keeps the Earth and the Sun off the card until the answer shows', async () => {
    await openStory('question');
    expect(document.querySelector('.story-sky')).not.toBeNull();
    expect(document.querySelector('.story-earth')).toBeNull();
    press('Show answer');
    await waitFor(() => expect(document.querySelector('.story-earth')).not.toBeNull());
  });

  it('asks a missed question again the next day, and later says that it caught a Joker', async () => {
    await openStory('question', 'answer');
    const steps: [button: string, title: string][] = [
      ['Not yet', 'Next day. Know it now?'],
      ['I know it now', '4 days later. Still know it?'],
      ['I still know it', '2 weeks later. Still know it?'],
      ['I still know it', 'You earned a card.'],
      ['Turn it over', 'It’s an Ace.'],
    ];
    for (const [button, nextTitle] of steps) {
      press(button);
      await waitFor(() => expect(title()).toBe(nextTitle));
    }
    press('Skip');
    expect(
      screen.getByText('You just caught him. You missed a question, then got it right another day.'),
    ).toBeDefined();
  });

  it('keeps the plain words about the Joker for a visitor who missed the question and skipped the rest', async () => {
    await openStory('question', 'answer');
    press('Not yet');
    press('Skip');
    expect(screen.getByText('Miss a question, get it right another day, and you catch him.')).toBeDefined();
  });

  it('takes the caught Joker back when the visitor returns and says they knew the answer', async () => {
    await openStory('question', 'answer');
    press('Not yet');
    press('I know it now');
    press('Back');
    await waitFor(() => expect(title()).toBe('Next day. Know it now?'));
    press('Back');
    await waitFor(() => expect(title()).toBe('Did you know it?'));
    press('I knew it');
    press('Skip');
    expect(screen.getByText('Miss a question, get it right another day, and you catch him.')).toBeDefined();
  });

  it('starts from the opening when the browser remembers a screen that no longer exists', async () => {
    await openStory('question', 'answer', 'nextDay', 'daysLater');
    expect(title()).toBe('How rare can you go?');
  });

  it.each([
    { path: 'known at once', buttons: [], firstButton: 'I knew it' },
    { path: 'missed at first', buttons: ['Not yet'], firstButton: 'I know it now' },
  ])('fills the example schedule with each wait, and leaves it out before the first, when $path', async (path) => {
    await openStory('question', 'answer');
    path.buttons.forEach(press);
    expect(screen.queryByText('Example schedule')).toBeNull();
    const steps = [
      [path.firstButton, '4 days'],
      ['I still know it', '2 weeks: Keeper'],
      ['I still know it', 'Over a month: Ace'],
    ];
    for (const [button, wait] of steps) {
      press(button);
      const waits = within(screen.getByRole('list', { name: 'Example schedule' })).getAllByRole('listitem');
      expect(waits.find((each) => each.getAttribute('aria-current') === 'step')?.textContent).toBe(wait);
    }
  });

  it.each([
    { path: 'known at once', buttons: ['I knew it', 'I still know it'] },
    { path: 'missed at first', buttons: ['Not yet', 'I know it now', 'I still know it'] },
  ])('shows that the question is a Keeper weeks later, before it becomes an Ace, when $path', async ({ buttons }) => {
    const { container } = await openStory('question', 'answer');
    const keeper = () => container.querySelector('.story-keeper');
    for (const button of buttons) {
      expect(keeper()).toBeNull();
      press(button);
    }
    expect(keeper()?.textContent).toBe('1Keeper');
    expect(screen.getByText('It’s a Keeper now. Know it again, and it becomes an Ace.')).toBeDefined();
    press('I still know it');
    expect(keeper()).toBeNull();
  });

  it('turns the question card over with a tap on the card itself, but not the answer', async () => {
    const { container } = await openStory('question');
    const cardTap = () => container.querySelector('.story-question-tap');
    fireEvent.click(cardTap()!);
    expect(title()).toBe('Did you know it?');
    expect(cardTap()).toBeNull();
  });

  it('starts the slider at 1 Ace, changes the title once the hand rests, and remembers the visitor’s place', async () => {
    await openStory('collection');
    const slider = () => screen.getByRole('slider', { name: 'Number of Aces' });
    expect(slider().getAttribute('aria-valuetext')).toBe('1 Ace');
    fireEvent.change(slider(), { target: { value: '5' } });
    expect(slider().getAttribute('aria-valuetext')).toBe('2,500 Aces');
    expect(title()).toBe('Collect more Aces.');
    await waitFor(() => expect(title()).toBe('Two more to go.'));
    press('Who’s next?');
    press('Back');
    await waitFor(() => expect(title()).toBe('Two more to go.'));
    expect(slider().getAttribute('aria-valuetext')).toBe('2,500 Aces');
    expect(screen.getByRole('button', { name: 'Who’s next?' })).toBeDefined();
  });

  it('shows the last card with the button, which then leads on', async () => {
    await openStory('collection');
    expect(screen.queryByRole('button', { name: 'Who’s next?' })).toBeNull();
    press('See them all');
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('2,500 Aces');
    expect(screen.queryByRole('button', { name: 'See them all' })).toBeNull();
    press('Who’s next?');
    expect(title()).toBe('Think you can get both?');
  });

  it('draws the burst while the card lies face down, then starts it before the words change', async () => {
    const { container } = await openStory('faceDown');
    const drawn = () => [...container.querySelectorAll('.story-burst, .story-flying-heart, .story-card > .ace-card')];
    const drawnBefore = drawn();
    expect(drawnBefore.length).toBeGreaterThan(2);
    expect(container.querySelector('.story-burst[data-waiting]')).not.toBeNull();
    press('Turn it over');
    expect(container.querySelector('.story-burst[data-waiting]')).toBeNull();
    expect(title()).toBe('You earned a card.');
    await waitFor(() => expect(title()).toBe('It’s an Ace.'));
    expect(drawn()).toHaveLength(drawnBefore.length);
    drawn().forEach((element, index) => expect(element).toBe(drawnBefore[index]));
  });

  it('shows that the Ace sits out the next reviews, with room kept for it before the card turns', async () => {
    const { container } = await openStory('faceDown');
    const picture = () => container.querySelector('.story-next-reviews');
    expect(picture()?.hasAttribute('data-waiting')).toBe(true);
    press('Turn it over');
    await waitFor(() => expect(title()).toBe('It’s an Ace.'));
    expect(picture()?.hasAttribute('data-waiting')).toBe(false);
    const describedBy = screen.getByRole('heading', { level: 1 }).getAttribute('aria-describedby');
    expect(document.getElementById(describedBy ?? '')).toBe(picture());
    expect(picture()?.textContent).toBe('Your next reviewsOff for a month or more');
  });

  it('stays on the hand after a double tap on the button that deals it', async () => {
    await openStory('collection');
    for (const name of ['See them all', 'Who’s next?']) {
      const button = screen.getByRole('button', { name });
      fireEvent.pointerDown(button, { pointerType: 'touch' });
      fireEvent.click(button, { detail: 1 });
    }
    expect(screen.getByRole('button', { name: 'Who’s next?' })).toBeDefined();
  });

  it('answers a pet from the visitor with hearts from Scout', async () => {
    const { container } = await openStory('ending');
    const firstHeart = container.querySelector('.story-love');
    expect(screen.queryByText('Scout is happy.')).toBeNull();
    press('Pet Scout');
    expect(container.querySelector('.story-love')).not.toBe(firstHeart);
    expect(screen.getByText('Scout is happy.')).toBeDefined();
    expect(title()).toBe('Your turn.');
  });

  it('says about how long 100 Aces, the Queen and the King take', async () => {
    await openStory('royals');
    const waits = screen.getAllByRole('definition').map((wait) => wait.textContent);
    expect(screen.getAllByRole('term').map((name) => name.textContent)).toEqual(['100 Aces', 'The Queen', 'The King']);
    expect(waits).toEqual(['6 weeks', '18 months', '22 months']);
    expect(screen.getByText('Your 4,000th Ace brings out the Queen. Your 5,000th, the King himself.')).toBeDefined();
  });

  it('shows the colors of the Queen and the King for a moment, then again on a tap', async () => {
    await openStory('royals');
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    press('Light up the Queen');
    const letPass = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    const cardsInColor = () =>
      ['Queen', 'King'].filter((name) => screen.getByRole('button', { name: `Light up the ${name}` }).dataset.lit);
    expect(cardsInColor()).toEqual(['Queen']);
    letPass(1500);
    press('Light up the Queen');
    letPass(1500);
    expect(cardsInColor()).toEqual(['Queen']);
    letPass(500);
    expect(cardsInColor()).toEqual([]);
  });

  it('goes back one screen with Back and with the browser, and leaves from the first screen', async () => {
    const { router } = await openStory();
    press('Try one');
    press('Show answer');
    press('Back');
    await waitFor(() => expect(title()).toBe('Try this one.'));
    act(() => void router.navigate(-1));
    await waitFor(() => expect(title()).toBe('How rare can you go?'));
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    act(() => void router.navigate(-1));
    await screen.findByRole('heading', { level: 1, name: 'Help' });
  });

  it('skips to the last screen, where Skip is gone and Back returns to where it was tapped', async () => {
    await openStory('question');
    press('Skip');
    expect(title()).toBe('Your turn.');
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    press('Back');
    await waitFor(() => expect(title()).toBe('Try this one.'));
  });

  it('comes back from Skip to the answer without turning the card again', async () => {
    const { container } = await openStory('question');
    const turningCard = () => container.querySelector('[data-turns-away]');
    press('Show answer');
    expect(turningCard()).not.toBeNull();
    press('Skip');
    press('Back');
    await waitFor(() => expect(title()).toBe('Did you know it?'));
    expect(turningCard()).toBeNull();
  });

  it('shows the Ace screens in the dark and gives the visitor’s own theme back after', async () => {
    await openStory('question', 'answer', 'dayFour', 'daySeventeen');
    expect(themeShown()).toBe('light');
    for (const button of ['I still know it', 'Turn it over', 'Collect more', 'See them all', 'Who’s next?']) {
      fireEvent.click(await screen.findByRole('button', { name: button }));
      expect(themeShown(), button).toBe('dark');
    }
    press('Meet three more');
    expect(themeShown()).toBe('light');
  });

  it('gives the visitor’s own theme back when they leave from a dark screen', async () => {
    const { router } = await openStory('royals');
    expect(themeShown()).toBe('dark');
    act(() => void router.navigate('/help'));
    await screen.findByRole('heading', { level: 1, name: 'Help' });
    expect(themeShown()).toBe('light');
  });

  it('starts from the beginning when the saved place is not a screen it knows', async () => {
    await openStory('a-screen-from-an-older-version');
    expect(title()).toBe('How rare can you go?');
  });

  it('sends a signed-in learner to Today at the end', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
        if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
        return jsonResponse(404);
      }),
    );
    await openStory('ending');
    expect((await screen.findByRole('link', { name: 'Go to Today' })).getAttribute('href')).toBe('/today');
    expect(screen.getByText('The questions you remember for weeks become Aces.')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Browse reviewers' })).toBeNull();
  });

  describe('while the visitor reads', () => {
    const drawnAhead = () => document.querySelector<HTMLElement>('.story-drawn-ahead');
    const showMotionIn = (browser: 'Chromium' | 'Safari') => {
      vi.stubGlobal('matchMedia', () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      Object.assign(Element.prototype, { animate: () => ({ cancel: () => {} }) });
      onTestFinished(() => void Reflect.deleteProperty(Element.prototype, 'animate'));
      vi.stubGlobal('CSS', {
        supports: (property: string) => browser === 'Safari' && property === 'hanging-punctuation',
      });
    };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    async function openAndHoldTime(...screens: string[]) {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      onTestFinished(() => void vi.useRealTimers());
      return openStory(...screens);
    }

    async function screensDrawnFor(ms: number) {
      const drawn: string[] = [];
      for (let waited = 0; waited < ms; waited += 50) {
        await pass(50);
        const ahead = drawnAhead();
        if (!ahead || ahead.dataset.screen === drawn.at(-1)) continue;
        drawn.push(ahead.dataset.screen!);
        expect(ahead.hasAttribute('inert')).toBe(true);
        expect(ahead.getAttribute('aria-hidden')).toBe('true');
      }
      return drawn;
    }

    it('draws the heavy screens first, then every other later screen once, hidden from everyone', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime('question', 'answer', 'dayFour');
      expect(await screensDrawnFor(8000)).toEqual([
        'firstAce',
        'collection',
        'daySeventeen',
        'faceDown',
        'royals',
        'ending',
      ]);
      expect(title()).toBe('4 days later. Still know it?');
      expect(drawnAhead()).toBeNull();
    });

    it('finishes the heavy screens first on a slow device too', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime();
      vi.stubGlobal('requestAnimationFrame', (draw: () => void) => window.setTimeout(draw, 200));
      vi.stubGlobal('cancelAnimationFrame', (frame: number) => window.clearTimeout(frame));
      const drawn = await screensDrawnFor(12_000);
      expect(drawn.slice(0, 2)).toEqual(['firstAce', 'collection']);
      expect(drawn.filter((name) => name === 'collection')).toHaveLength(1);
    });

    it('draws only the burst at first while the Ace lies face down, because the next press plays it', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime('faceDown');
      expect(await screensDrawnFor(1500)).toEqual(['firstAce']);
      expect((await screensDrawnFor(1000))[0]).toBe('collection');
    });

    it('leaves the King and the Queen for a longer rest, so a quick press on the hand stays smooth', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime('collection');
      expect(await screensDrawnFor(1500)).toEqual([]);
      expect(await screensDrawnFor(3000)).toEqual(['royals', 'ending']);
    });

    it('draws the colors of the King and the Queen at once, not after their usual wait', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime('collection');
      while (!drawnAhead()) await pass(50);
      await pass(100);
      expect(drawnAhead()?.dataset.screen).toBe('royals');
      expect(drawnAhead()?.querySelectorAll('.story-royal-colors')).toHaveLength(2);
    });

    const setDuration = (token: string, duration: string) => {
      document.documentElement.style.setProperty(token, duration);
      onTestFinished(() => void document.documentElement.style.removeProperty(token));
    };

    it('draws nothing when the burst starts, even after a turn slower than the wait for a rest', async () => {
      showMotionIn('Chromium');
      setDuration('--duration-leave', '1000ms');
      await openAndHoldTime('faceDown');
      expect(await screensDrawnFor(1300)).toEqual(['firstAce']);
      expect(drawnAhead()).toBeNull();
      const drawn: (string | undefined)[] = [];
      const observer = new MutationObserver((changes) => {
        for (const { addedNodes } of changes)
          for (const node of addedNodes)
            if (node instanceof HTMLElement && node.matches('.story-drawn-ahead')) drawn.push(node.dataset.screen);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      onTestFinished(() => observer.disconnect());
      press('Turn it over');
      await waitFor(() => expect(title()).toBe('It’s an Ace.'));
      await pass(100);
      expect(drawn).toEqual([]);
    });

    it('stops drawing when the browser goes back, which sends no press', async () => {
      showMotionIn('Chromium');
      const { router } = await openAndHoldTime();
      press('Try one');
      await waitFor(() => expect(title()).toBe('Try this one.'));
      while (!drawnAhead()) await pass(50);
      setDuration('--duration-fade', '160ms');
      await act(() => router.navigate(-1));
      expect(title()).toBe('Try this one.');
      expect(drawnAhead()).toBeNull();
    });

    it('leaves the reviewers to load on the last screen itself', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime('collection', 'royals');
      while (drawnAhead()?.dataset.screen !== 'ending') await pass(50);
      expect(drawnAhead()?.querySelector('a')).toBeNull();
    });

    it.each(['pointermove', 'click', 'keydown', 'wheel', 'scroll'])(
      'stops drawing on %s, and goes on after a rest',
      async (input) => {
        showMotionIn('Chromium');
        await openAndHoldTime();
        await pass(500);
        expect(drawnAhead()).not.toBeNull();
        fireEvent(window, new Event(input));
        expect(drawnAhead()).toBeNull();
        await pass(300);
        expect(drawnAhead()).toBeNull();
        await pass(200);
        expect(drawnAhead()).not.toBeNull();
      },
    );

    it('waits until the cards on the screen have landed', async () => {
      showMotionIn('Chromium');
      await openAndHoldTime();
      const story = document.querySelector<HTMLElement>('.story')!;
      const landing = { playState: 'running', effect: { getComputedTiming: () => ({ endTime: 600 }) } };
      const turningForever = { playState: 'running', effect: { getComputedTiming: () => ({ endTime: Infinity }) } };
      const getAnimations = vi.fn(() => [landing, turningForever] as unknown as Animation[]);
      Object.assign(story, { getAnimations });
      await pass(3000);
      expect(drawnAhead()).toBeNull();
      getAnimations.mockReturnValue([turningForever] as unknown as Animation[]);
      await pass(300);
      expect(drawnAhead()).not.toBeNull();
    });

    it('draws nothing ahead with reduced motion', async () => {
      vi.stubGlobal('CSS', { supports: () => false });
      await openAndHoldTime();
      await pass(3000);
      expect(drawnAhead()).toBeNull();
    });

    it('draws nothing ahead in Safari', async () => {
      showMotionIn('Safari');
      await openAndHoldTime();
      await pass(3000);
      expect(drawnAhead()).toBeNull();
    });
  });
});
