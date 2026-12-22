import type { AccountGateway, DeletionCancelResult } from './account';
import { checkLostAnswer } from './lostAnswer';

type CancelResult = DeletionCancelResult | { outcome: 'unchanged' | 'maybe-kept' };

export async function requestAccountDeletion(gateway: AccountGateway, password: string) {
  const result = await gateway.requestDeletion(password);
  return result.outcome === 'unconfirmed' ? checkLostAnswer(gateway) : result;
}

/**
 * Keeps an account that is waiting to be deleted. A lost answer, or a second request after the first one worked, can
 * hide a kept account, so both check who is signed in before reporting a problem.
 */
export async function keepAccount(gateway: AccountGateway, username: string | undefined): Promise<CancelResult> {
  const result = await gateway.cancelDeletion();
  if (result.outcome !== 'unconfirmed' && result.outcome !== 'recovery-ended') return result;
  try {
    const profile = await gateway.current();
    if (profile && (username === undefined || profile.username === username)) {
      return { outcome: 'kept', username: profile.username };
    }
    if (result.outcome === 'recovery-ended') return result;
    const deadline = await gateway.deletionDeadline();
    if (deadline === 'passed') return { outcome: 'deadline-passed' };
    return { outcome: deadline === null ? 'maybe-kept' : 'unchanged' };
  } catch {
    return result;
  }
}
