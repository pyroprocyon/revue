import { queryOptions } from '@tanstack/react-query';
import type { AccountGateway, RecoveryEmail } from './account';

export function recoveryEmailQuery(gateway: AccountGateway, username: string) {
  return queryOptions({
    queryKey: ['recovery-email', username],
    queryFn: ({ signal }) => gateway.recoveryEmail(signal),
    retry: false,
  });
}

/** What the server holds after an answer that doesn't settle it, or null when that can't be read either. */
async function savedEmail(gateway: AccountGateway): Promise<RecoveryEmail | null> {
  try {
    return await gateway.recoveryEmail();
  } catch {
    return null;
  }
}

export async function sendCodeTo(gateway: AccountGateway, address: string, password: string) {
  const result = await gateway.proposeRecoveryEmail(address, password);
  // A limit can refuse a second try after the first one sent a code but lost its answer.
  const limit = result.outcome === 'code-pause' || result.outcome === 'no-more-codes' ? result : null;
  if (!limit && result.outcome !== 'unconfirmed') return result;
  const email = await savedEmail(gateway);
  if (email?.waiting === address) return { outcome: 'already-waiting', limit } as const;
  return limit || !email ? result : ({ outcome: 'unchanged' } as const);
}

/**
 * Whether the address still waits. An earlier try whose answer was lost may have confirmed it already, and a password
 * change or another tab may have ended it.
 */
async function unlessSettled<Result>(gateway: AccountGateway, address: string, result: Result) {
  const email = await savedEmail(gateway);
  if (!email || email.waiting === address) return result;
  return { outcome: email.verified === address ? 'confirmed' : 'not-waiting', email } as const;
}

export async function confirmAddress(gateway: AccountGateway, address: string, code: string) {
  const result = await gateway.confirmRecoveryEmail(code);
  if (result.outcome !== 'unconfirmed' && result.outcome !== 'code-ended') return result;
  return unlessSettled(gateway, address, result);
}

export async function sendNewCode(gateway: AccountGateway, address: string) {
  const result = await gateway.resendEmailCode();
  return result.outcome === 'code-ended' ? unlessSettled(gateway, address, result) : result;
}

export async function cancelWaitingEmail(gateway: AccountGateway) {
  const result = await gateway.cancelRecoveryEmail();
  if (result.outcome !== 'unconfirmed') return result;
  const email = await savedEmail(gateway);
  if (!email) return result;
  return { outcome: email.waiting === null ? 'canceled' : 'unchanged' } as const;
}

export async function removeEmail(gateway: AccountGateway, password: string) {
  const result = await gateway.removeRecoveryEmail(password);
  if (result.outcome !== 'unconfirmed') return result;
  const email = await savedEmail(gateway);
  if (!email) return result;
  return { outcome: email.verified === null ? 'removed' : 'unchanged' } as const;
}
