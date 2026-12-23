import { queryOptions } from '@tanstack/react-query';
import type { AccountGateway } from './account';

export function recoveryEmailQuery(gateway: AccountGateway, username: string) {
  return queryOptions({
    queryKey: ['recovery-email', username],
    queryFn: ({ signal }) => gateway.recoveryEmail(signal),
    retry: false,
  });
}
