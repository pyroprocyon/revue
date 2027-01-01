/** A shared deck that was just saved, and the test date its link carried. */
export type SavedCopy = { cardCount: number; test: { date: string; type: 'QUIZ' | 'EXAM'; daysLeft: number } | null };

export type RouteState = {
  sessionExpired?: boolean;
  signedOutRevision?: string | null;
  fromLibrary?: boolean;
  fromPublished?: boolean;
  trialPreviewKey?: string;
  tryingDeck?: true;
  fromSavedSetList?: boolean;
  returnedReviewerId?: string;
  fromHelp?: true | number;
  fromWorkspace?: boolean;
  previousCursors?: (string | undefined)[];
  savedCardCursors?: (string | undefined)[];
  createdDeck?: boolean;
  importedCards?: number;
  savedCopy?: SavedCopy;
  pastedText?: string;
  aiChatHelper?: true;
  todayJustRead?: boolean;
  deletionScheduledFor?: string;
  deletionUnconfirmed?: boolean;
  deletionUsername?: string;
  /** The username or email that the next sign-in or reset page starts with. */
  accountName?: string;
  resetStep?: 'code' | 'answer-lost';
  createdAccount?: string;
  /** The screens of How it works that the visitor went through, with the one on screen last. */
  storyPath?: readonly string[];
};

export const OPENED_FROM_LIBRARY: RouteState = { fromLibrary: true };
export const OPENED_FROM_PUBLISHED: RouteState = { fromPublished: true };
export const OPENED_FROM_HELP: RouteState = { fromHelp: true };
export const CREATED_DECK: RouteState = { createdDeck: true };
export const TRYING_DECK: RouteState = { tryingDeck: true };
export const OPENED_FOR_AI_CHAT: RouteState = { aiChatHelper: true };
export const OPENED_FROM_WORKSPACE: RouteState = { fromWorkspace: true };
export const TODAY_JUST_READ: RouteState = { todayJustRead: true };

export function previousCursorsState(previousCursors: (string | undefined)[]): RouteState {
  return { previousCursors };
}

export function createdAccountState(username: string): RouteState {
  return { createdAccount: username };
}

export function importedCardsState(importedCards: number): RouteState {
  return { importedCards };
}

export function savedCopyState(savedCopy: SavedCopy): RouteState {
  return { savedCopy };
}

export function routeState(location: { state: unknown }): RouteState {
  return (location.state ?? {}) as RouteState;
}
