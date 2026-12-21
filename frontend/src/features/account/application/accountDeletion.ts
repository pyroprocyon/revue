import type { AccountGateway, DeletionCancelResult, DeletionRequestResult } from './account';

type RequestResult =
  | Exclude<DeletionRequestResult, { outcome: 'unconfirmed' }>
  | { outcome: 'unconfirmed' | 'unchanged' | 'maybe-scheduled' };

type CancelResult = DeletionCancelResult | { outcome: 'unchanged' | 'maybe-kept' };

/**
 * Asks to delete the signed-in account. When the answer is lost, the session shows what happened: a scheduled deletion
 * ends it.
 */
export async function requestAccountDeletion(gateway: AccountGateway, password: string): Promise<RequestResult> {
  const result = await gateway.requestDeletion(password);
  if (result.outcome !== 'unconfirmed') return result;
  try {
    return { outcome: (await gateway.current()) === null ? 'maybe-scheduled' : 'unchanged' };
  } catch {
    return { outcome: 'unconfirmed' };
  }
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
