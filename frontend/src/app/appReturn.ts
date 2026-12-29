import { isTextEntryField } from '../shared/ui/textEntryField';

// iOS can ignore a new size while it animates the app back, and the page can't see when that ends. These are guesses:
// soon enough to go unnoticed, then once more for a slow return.
const MEASURE_AFTER_MS = [500, 2_000];
const SETTINGS_TO_CHANGE = /,\s*(?:minimum-scale|interactive-widget)=[\w.-]+/g;

// After the learner switched apps, an iPhone left the Home Screen app a little shrunk, with the phone navigation below
// the screen and the end of the page out of reach. A related report is WebKit bug 313800. A changed viewport tag makes
// WebKit work out the page's scale again. From iOS 27.3, a changed interactive-widget also makes it send the page its
// size again if that size is out of date.
export function watchReturnToApp() {
  const viewportTag = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!viewportTag || !isIosHomeScreenApp()) return;
  const { content } = viewportTag;
  let timers: number[] = [];

  const measureAgain = () => {
    if (isTextEntryField(document.activeElement)) return;
    viewportTag.content = content.replace(SETTINGS_TO_CHANGE, '');
    // iOS notices only a change that lasts past a drawn frame.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        viewportTag.content = content;
      }),
    );
  };
  const stopTimers = () => timers.forEach((timer) => window.clearTimeout(timer));
  const measureWhenVisible = () => {
    stopTimers();
    if (document.visibilityState === 'visible')
      timers = MEASURE_AFTER_MS.map((delay) => window.setTimeout(measureAgain, delay));
  };

  // A return can also load the page again, for a new version of the app, and the new page sees no return.
  measureWhenVisible();
  document.addEventListener('visibilitychange', measureWhenVisible);
  return () => {
    stopTimers();
    document.removeEventListener('visibilitychange', measureWhenVisible);
  };
}

function isIosHomeScreenApp() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
