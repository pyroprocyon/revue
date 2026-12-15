/** The page behind an open modal stops scrolling, so a page that showed a scrollbar keeps that space to stay in place. */
export function openModalDialog(dialog: HTMLDialogElement | null | undefined) {
  if (!dialog || dialog.open) return;
  dialog.toggleAttribute('data-preserve-scrollbar-gutter', window.innerWidth > document.documentElement.clientWidth);
  dialog.showModal();
}

/** Opening a dialog on top of an unanswered prompt would hide the prompt, so `open` waits until no prompt is open.
    Browser Back can replace the prompt with a new one, so each close looks for another. */
export function openAfterPrompt(findPrompt: () => HTMLDialogElement | null | undefined, open: () => void) {
  let prompt: HTMLDialogElement | null | undefined;
  function openOrWait() {
    prompt = findPrompt();
    if (prompt) prompt.addEventListener('close', openOrWait, { once: true });
    else open();
  }
  openOrWait();
  return () => prompt?.removeEventListener('close', openOrWait);
}
