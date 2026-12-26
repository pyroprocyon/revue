import type { PublicSet, ReviewerGroup, TrialCard, TrialCards } from '../features/catalog/application/publicContent';

export const historySet: PublicSet = {
  setKey: 'watawat-at-lupang-hinirang',
  shareCode: '1',
  title: 'Watawat at Lupang Hinirang',
  description: 'Five moments from Mactan to Malolos.',
  publisherName: 'Revue',
  cardCount: 5,
  trialAvailable: true,
  saveAllowed: false,
};

export const natureSet: PublicSet = {
  setKey: 'totoo-ba-yan',
  shareCode: '2',
  title: 'Totoo Ba Yan?',
  description: 'From Mount Apo to the Sulu Sea.',
  publisherName: 'Revue',
  cardCount: 5,
  trialAvailable: true,
  saveAllowed: false,
};

export const reviewerGroups: ReviewerGroup[] = [{ title: 'Start here', reviewers: [historySet, natureSet] }];

// All shared cards have sources. Card 1 has an optional note; card 3 links to its source.
const SOURCES: Record<number, string> = {
  1: 'Grade 6 book, page 45',
  3: 'Class handout: https://example.com/handout-3',
};

function trialCard(number: number): TrialCard {
  return {
    key: `card-${number}`,
    question: `Question ${number}?`,
    answer: `Answer ${number}.`,
    explanation: number === 1 ? 'Note 1.' : null,
    source: SOURCES[number] ?? `Class notes, page ${number}`,
  };
}

export const historyCards: TrialCards = {
  setTitle: 'Watawat at Lupang Hinirang',
  publisherName: 'Revue',
  shareCode: historySet.shareCode,
  saveAllowed: false,
  cards: [1, 2, 3, 4, 5].map(trialCard),
};
