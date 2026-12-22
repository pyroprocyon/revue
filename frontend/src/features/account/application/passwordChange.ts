import type { AccountGateway, NewPassword } from './account';
import { checkLostAnswer } from './lostAnswer';

export async function changePassword(gateway: AccountGateway, passwords: NewPassword) {
  const result = await gateway.changePassword(passwords);
  return result.outcome === 'unconfirmed' ? checkLostAnswer(gateway) : result;
}
