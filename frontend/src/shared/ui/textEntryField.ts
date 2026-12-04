const TEXT_INPUT_TYPES = new Set(['text', 'password', 'email', 'search', 'tel', 'url']);

export const MIN_SOFTWARE_KEYBOARD_HEIGHT = 120;

export function isTextEntryField(element: Element | null): element is HTMLTextAreaElement | HTMLInputElement {
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type);
}
