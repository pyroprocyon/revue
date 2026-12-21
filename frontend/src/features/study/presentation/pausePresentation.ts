import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Exam, ExamChoice } from '../application/exams';
import { examListTitle } from './examPresentation';

/** Cards due today in each of Today's topics, by topic ID. */
export type DueCards = ReadonlyMap<string, number>;

export function dueTodayText(decks: readonly ExamChoice[], dueCards: DueCards) {
  const due = decks.reduce((total, deck) => total + (dueCards.get(deck.id) ?? 0), 0);
  if (decks.length === 1) return due === 0 ? 'No cards due today' : `${countText(due)} ${cardNoun(due)} due today`;
  if (due === 0) return `${decks.length} decks with no cards due today`;
  return `${decks.length} decks have ${countText(due)} ${cardNoun(due)} due today`;
}

export function pauseNotice(offered: readonly ExamChoice[], paused: readonly ExamChoice[]) {
  if (paused.length > 0) {
    const one = paused.length === 1;
    return {
      title: one ? `${paused[0].title} paused.` : `${paused.length} decks paused.`,
      detail: `You can resume ${one ? 'it' : 'them'} in Library.`,
    };
  }
  const one = offered.length === 1;
  const all = offered.length === 2 ? 'Both decks' : `All ${offered.length} decks`;
  return {
    title: one ? `${offered[0].title} stays in Today.` : `${all} stay in Today.`,
    detail: `You can pause ${one ? 'it' : 'them'} from ${examListTitle}.`,
  };
}

const DECKS_NAMED = 3;

/** Says why some of the exam's decks can't be chosen. */
export function stayingText(staying: readonly ExamChoice[], stayingFor: readonly Exam[]) {
  const titles = staying.slice(0, DECKS_NAMED).map((deck) => deck.title);
  const unnamed = staying.length - titles.length;
  const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    unnamed > 0 ? [...titles, `${unnamed} more`] : titles,
  );
  const tests = stayingFor.length === 1 ? stayingFor[0].name : 'later tests';
  return `${names} ${staying.length === 1 ? 'stays' : 'stay'} in Today for ${tests}.`;
}
