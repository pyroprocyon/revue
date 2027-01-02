import { motionDuration, prefersReducedMotion } from '../../../shared/ui/motion';

type Box = Readonly<{ left: number; top: number; width: number; height: number }>;
type Flight = Readonly<{ card: HTMLElement; animation: Animation }>;

/** Where the title rests in its dialog, without the slide the dialog may still be making. */
function restingBox(title: HTMLElement): Box {
  const dialog = title.offsetParent;
  const insideDialog = dialog instanceof HTMLElement;
  return {
    left: title.offsetLeft + (insideDialog ? dialog.offsetLeft + dialog.clientLeft - dialog.scrollLeft : 0),
    top: title.offsetTop + (insideDialog ? dialog.offsetTop + dialog.clientTop - dialog.scrollTop : 0),
    width: title.offsetWidth,
    height: title.offsetHeight,
  };
}

const px = (value: number) => `${value}px`;

function startFlight(title: HTMLElement, from: Box, to: Box, duration: number): Flight {
  const card = title.cloneNode(true) as HTMLElement;
  card.popover = 'manual';
  card.inert = true;
  card.setAttribute('aria-hidden', 'true');
  card.classList.add('card-in-flight');
  Object.assign(card.style, {
    left: px(to.left),
    top: px(to.top),
    width: px(to.width),
    height: px(to.height),
    visibility: 'visible',
  });
  document.body.append(card);
  card.showPopover();
  const easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-smooth').trim() || 'ease';
  const x = from.left - to.left;
  const y = from.top - to.top;
  const animation = card.animate(
    [
      { transform: `translate(${px(x)}, ${px(y)})`, width: px(from.width), height: px(from.height) },
      // On the way, the card rises toward the learner a little.
      { transform: `translate(${px(x * 0.35)}, ${px(y * 0.45 - 10)}) scale(1.03)`, offset: 0.45 },
      { transform: 'none', width: px(to.width), height: px(to.height) },
    ],
    { duration, easing },
  );
  return { card, animation };
}

export type LiftedCard = ReturnType<typeof liftCard>;

/** The held card leaves its row and becomes the menu's title, so its question shows once. */
export function liftCard(row: HTMLElement, title: HTMLElement) {
  const moves = typeof title.animate === 'function' && !prefersReducedMotion();
  const listItem = row.closest('li') ?? row;
  let flight: Flight | null = null;
  let returning = false;
  let released = false;

  function fly(from: Box, to: Box, duration: number, onLanded: () => void) {
    flight?.animation.cancel();
    flight?.card.remove();
    const started = startFlight(title, from, to, duration);
    flight = started;
    title.style.visibility = 'hidden';
    started.animation.onfinish = () => {
      started.card.remove();
      if (flight === started) flight = null;
      onLanded();
    };
  }

  function setDown() {
    flight?.animation.cancel();
    flight?.card.remove();
    flight = null;
    title.style.removeProperty('visibility');
    delete listItem.dataset.cardLifted;
  }

  function putBack() {
    // Later views of the dialog have no title to fly from.
    if (released) return;
    returning = true;
    if (!moves || !row.isConnected) {
      setDown();
      return;
    }
    const from = (flight?.card ?? title).getBoundingClientRect();
    fly(from, row.getBoundingClientRect(), motionDuration('--duration-spring'), () => {
      delete listItem.dataset.cardLifted;
    });
  }

  function takeOff() {
    if (released || returning) return;
    fly(row.getBoundingClientRect(), restingBox(title), motionDuration('--duration-rise'), () =>
      title.style.removeProperty('visibility'),
    );
  }

  if (moves) {
    title.style.visibility = 'hidden';
    // The dialog opens later in this same update, and its title has no size before that.
    queueMicrotask(takeOff);
  }
  listItem.dataset.cardLifted = '';

  /** The menu left the screen. A card on its way back to the row still lands. */
  function release() {
    released = true;
    if (!returning) setDown();
  }
  return { putBack, release };
}
