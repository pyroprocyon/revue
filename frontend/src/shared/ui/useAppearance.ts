import { useSyncExternalStore } from 'react';
import { savedAppearance, subscribeToAppearance, type Appearance } from './appearance';

const serverAppearance = (): Appearance => 'system';

export function useAppearance() {
  return useSyncExternalStore(subscribeToAppearance, savedAppearance, serverAppearance);
}
