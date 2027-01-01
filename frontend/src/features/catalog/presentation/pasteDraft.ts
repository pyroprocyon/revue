import { useCallback, useEffect, useState } from 'react';
import { randomUuid } from '../../../shared/randomUuid';
import { forgetPasteDraft, pasteDraftKey } from '../../../shared/navigation/learnerBrowserData';

/** What happened when the learner last took the prompt for their AI chat, or null when they haven't. */
export type PromptStatus = 'copied' | 'failed' | null;
type PasteDraft = {
  title: string;
  text: string;
  prompt: PromptStatus;
  /** Sent with each save. A reload can hide that a save worked, and the same id keeps a repeat from saving twice. */
  requestId: string;
};
type StoredDraft = PasteDraft & { deckId: string };

const NEW_DECK = 'new';

function newDraft(kept: Partial<PasteDraft> = {}): PasteDraft {
  return { title: '', text: '', prompt: null, requestId: randomUuid(), ...kept };
}

/**
 * The text a learner pastes, kept in this tab. They leave Revue for their AI chat in the middle of the task, and a
 * phone can reload the page while they are away. Only the latest deck's draft is kept.
 */
export function usePasteDraft(username: string, deckId = NEW_DECK, pastedText = '') {
  const [draft, setDraft] = useState<PasteDraft>(() => {
    const stored = storedDraft(username);
    return stored?.deckId === deckId ? stored : newDraft({ text: pastedText });
  });

  useEffect(() => {
    const used = draft.title || draft.text || draft.prompt;
    if (used || storedDraft(username)?.deckId === deckId) store(username, { ...draft, deckId });
  }, [username, deckId, draft]);

  // A reload skips this. Leaving inside Revue means the learner saved the text or chose to discard it. The empty record
  // stays, because the browser's history can still hold the discarded text for this page.
  useEffect(
    () => () => {
      const stored = storedDraft(username);
      if (stored?.deckId === deckId) store(username, { ...newDraft({ prompt: stored.prompt }), deckId });
    },
    [username, deckId],
  );

  const change = useCallback((next: Partial<PasteDraft>) => setDraft((current) => ({ ...current, ...next })), []);
  return [draft, change] as const;
}

/** The deck now exists, so its page takes over what was pasted while creating it. */
export function givePasteDraftToDeck(username: string, deckId: string, { text, prompt }: PasteDraft) {
  if (text.trim() || prompt) store(username, { ...newDraft({ text, prompt }), deckId });
  else forgetPasteDraft(username);
}

function storedDraft(username: string): StoredDraft | null {
  try {
    return JSON.parse(sessionStorage.getItem(pasteDraftKey(username)) ?? 'null') as StoredDraft | null;
  } catch {
    return null;
  }
}

function store(username: string, draft: StoredDraft) {
  try {
    sessionStorage.setItem(pasteDraftKey(username), JSON.stringify(draft));
  } catch {
    // The page still holds the text. Only a reload would lose it.
  }
}
