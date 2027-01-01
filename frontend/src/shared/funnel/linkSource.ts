/** What this tab remembers until it closes: the newest link tag, the last reviewer shown and the steps already sent. */
type TabMemory = { tag?: string; reviewer?: string; counted?: string[]; deckToSave?: string; triedDecks?: string[] };

const TAB_MEMORY_KEY = 'revue.link-source';
const TAG_PARAMETER = 'from';
const VALID_TAG = /^[a-z0-9][a-z0-9-]{0,23}$/;
const UNKNOWN_TAG = 'unknown';

let memoryWithoutStorage: TabMemory = {};

export function tabMemory(): TabMemory {
  try {
    const stored = sessionStorage.getItem(TAB_MEMORY_KEY);
    return stored === null ? memoryWithoutStorage : (JSON.parse(stored) as TabMemory);
  } catch {
    return memoryWithoutStorage;
  }
}

export function rememberInTab(changes: TabMemory) {
  const memory = { ...tabMemory(), ...changes };
  try {
    sessionStorage.setItem(TAB_MEMORY_KEY, JSON.stringify(memory));
  } catch {
    memoryWithoutStorage = memory;
  }
}

/** Unlike a page address, no link from someone else can make a signed-in student save a deck. */
export function saveDeckAfterSignIn(code: string) {
  rememberInTab({ deckToSave: code });
}

export function takeDeckToSave(): string | undefined {
  const { deckToSave } = tabMemory();
  if (deckToSave !== undefined) rememberInTab({ deckToSave: undefined });
  return deckToSave;
}

/** Outlives the page, so the cover offers the same buttons after a reload or on the way back from sign-up. */
export function rememberTriedDeck(code: string) {
  rememberInTab({ triedDecks: [...new Set([...(tabMemory().triedDecks ?? []), code])] });
}

export function hasTriedDeck(code: string): boolean {
  return tabMemory().triedDecks?.includes(code) ?? false;
}

/** A long made-up tag would otherwise make the signup form too big for the server. */
export function readTag(search: string): string | undefined {
  const tag = new URLSearchParams(search).get(TAG_PARAMETER)?.trim().toLowerCase();
  if (!tag) return undefined;
  return VALID_TAG.test(tag) ? tag : UNKNOWN_TAG;
}

export function signupSource(): Record<string, string> {
  const { tag, reviewer } = tabMemory();
  return { ...(tag && { [TAG_PARAMETER]: tag }), ...(reviewer && { reviewer }) };
}
