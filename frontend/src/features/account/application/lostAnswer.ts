import type { AccountGateway } from './account';

/**
 * What became of a request that ends the session it came from, when its answer never arrived. A session that still works
 * means the server didn't carry it out.
 */
export async function checkLostAnswer(
  gateway: AccountGateway,
): Promise<{ outcome: 'session-ended' | 'unchanged' | 'unconfirmed' }> {
  try {
    return { outcome: (await gateway.current()) === null ? 'session-ended' : 'unchanged' };
  } catch {
    return { outcome: 'unconfirmed' };
  }
}
