export const STORY_SCREENS = [
  'opening',
  'question',
  'answer',
  'nextDay',
  'dayFour',
  'daySeventeen',
  'faceDown',
  'firstAce',
  'collection',
  'royals',
  'ending',
] as const;

export type StoryScreen = (typeof STORY_SCREENS)[number];

export function isStoryScreen(name: string): name is StoryScreen {
  return (STORY_SCREENS as readonly string[]).includes(name);
}

const SHOWN_IN_THE_DARK: ReadonlySet<StoryScreen> = new Set(['faceDown', 'firstAce', 'collection', 'royals']);

export function isShownInTheDark(screen: StoryScreen) {
  return SHOWN_IN_THE_DARK.has(screen);
}

/** The visitor missed the question, then knew it the next day, which is what a Joker is. */
export function hasCaughtJoker(path: readonly StoryScreen[]) {
  return path.includes('nextDay') && path.includes('dayFour');
}

export type StoryScreenProps = Readonly<{
  from?: StoryScreen;
  go: (screen: StoryScreen) => void;
}>;
