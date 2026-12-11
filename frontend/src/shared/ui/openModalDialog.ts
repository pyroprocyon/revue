/** The page behind an open modal stops scrolling, so a page that showed a scrollbar keeps that space to stay in place. */
export function openModalDialog(dialog: HTMLDialogElement | null | undefined) {
  if (!dialog || dialog.open) return;
  dialog.toggleAttribute('data-preserve-scrollbar-gutter', window.innerWidth > document.documentElement.clientWidth);
  dialog.showModal();
}
