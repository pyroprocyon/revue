import { matchPath } from 'react-router';
import { expect, it } from 'vitest';
import {
  DECK_ROUTE,
  PASTE_CARDS_ROUTE,
  REVIEW_TOPIC_ROUTE,
  SET_ROUTE,
  SET_SHARE_ROUTE,
  START_TOPIC_ROUTE,
  TRIAL_ROUTE,
  deckPath,
  pasteCardsPath,
  reviewTopicPath,
  setPath,
  setSharePath,
  trialPath,
} from './paths';

it('builds links with the parameters their configured pages read', () => {
  const routes = [
    [SET_ROUTE, setPath('sample'), { setKey: 'sample' }],
    [TRIAL_ROUTE, trialPath('sample'), { setKey: 'sample' }],
    [SET_SHARE_ROUTE, setSharePath('8'), { shareCode: '8' }],
    [DECK_ROUTE, deckPath('42'), { deckId: '42' }],
    [PASTE_CARDS_ROUTE, pasteCardsPath('42'), { deckId: '42' }],
    [REVIEW_TOPIC_ROUTE, reviewTopicPath('deck-42'), { topic: 'deck-42' }],
    [START_TOPIC_ROUTE, reviewTopicPath('deck-42', true), { topic: 'deck-42' }],
  ] as const;

  for (const [pattern, url, parameters] of routes) {
    expect(matchPath(pattern, url)?.params, url).toEqual(parameters);
  }
});
