import { queryOptions } from '@tanstack/react-query';
import type { AccountGateway } from './account';

export function studySettingsQuery(gateway: AccountGateway, username: string) {
  return queryOptions({
    queryKey: ['study-settings', username],
    queryFn: ({ signal }) => gateway.studySettings(signal),
    retry: false,
  });
}
