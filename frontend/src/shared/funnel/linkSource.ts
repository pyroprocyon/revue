/** What this tab remembers until it closes: the newest link tag, the last reviewer shown and the steps already sent. */
type TabMemory = { tag?: string; reviewer?: string; counted?: string[] };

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
