import { tabMemory } from '../../../shared/funnel/linkSource';
import { setSharePath } from '../../../shared/navigation/paths';

/** True only on the way back to that deck, because a visitor can press Save a copy and then go elsewhere. */
export function savesDeckAfterSignIn(returnTo: string | null): boolean {
  const { deckToSave } = tabMemory();
  return deckToSave !== undefined && returnTo === setSharePath(deckToSave);
}
