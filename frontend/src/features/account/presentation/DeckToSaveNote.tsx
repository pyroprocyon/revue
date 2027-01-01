import { savesDeckAfterSignIn } from './savesDeckAfterSignIn';
/** Tells a visitor who pressed Save a copy that the deck isn't lost behind these forms. */
export function DeckToSaveNote({ returnTo }: Readonly<{ returnTo: string | null }>) {
  if (!savesDeckAfterSignIn(returnTo)) return null;
  return (
    <p className="mt-3 text-body text-pretty text-muted">
      Your classmate’s deck will be in your Library when you finish.
    </p>
  );
}
