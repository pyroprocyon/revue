import { useQueryClient } from '@tanstack/react-query';
import { publicSessionKey } from '../../../shared/navigation/publicSession';
import { useAccountGateway } from './AccountProvider';

/**
 * Asks the server whether this browser is still signed in and tells the open page. No answer counts as signed out,
 * because the sign-in page would otherwise lead straight back to Account.
 */
export function useSessionCheck() {
  const gateway = useAccountGateway();
  const client = useQueryClient();

  return async () => {
    await client.cancelQueries({ queryKey: publicSessionKey, exact: true });
    const signedIn = await gateway.signedIn().catch(() => false);
    client.setQueryData(publicSessionKey, signedIn);
    return signedIn;
  };
}
