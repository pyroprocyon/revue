import { shownMilestonesKey } from '../../../shared/navigation/learnerBrowserData';
import { metalsFrom, type DeckMetal } from '../application/examAces';
import type { Milestone } from '../application/reachedToday';

function milestoneName(topic: string, milestone: Milestone) {
  return milestone.kind === 'aces' ? `aces-${milestone.aces}` : metalName(topic, milestone.metal);
}

function metalName(topic: string, metal: DeckMetal) {
  return `${topic}:${metal}`;
}

/** The names this browser already showed today. Only one day is kept, because the server compares with the day before. */
function shownOn(username: string, today: string): string[] {
  try {
    const [day, ...names] = localStorage.getItem(shownMilestonesKey(username))?.split(' ') ?? [];
    return day === today ? names : [];
  } catch {
    return [];
  }
}

/** Cards added after a deck turned gold can take it back to copper, which is no milestone that day. */
export function notShownYet(username: string, today: string, topic: string, milestones: readonly Milestone[]) {
  const shown = shownOn(username, today);
  return milestones.filter((milestone) => {
    if (milestone.kind === 'aces') return !shown.includes(milestoneName(topic, milestone));
    return !metalsFrom(milestone.metal).some((metal) => shown.includes(metalName(topic, metal)));
  });
}

export function rememberShownMilestones(
  username: string,
  today: string,
  topic: string,
  milestones: readonly Milestone[],
): void {
  const added = notShownYet(username, today, topic, milestones).map((milestone) => milestoneName(topic, milestone));
  if (added.length === 0) return;
  try {
    localStorage.setItem(shownMilestonesKey(username), [today, ...shownOn(username, today), ...added].join(' '));
  } catch {
    // With storage blocked, a milestone leads every finish of its day.
  }
}
