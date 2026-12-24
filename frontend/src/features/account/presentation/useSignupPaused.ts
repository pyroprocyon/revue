import { useQuery } from '@tanstack/react-query';
import { useAccountGateway } from './AccountProvider';

/**
 * Asked once per visit, so the page never changes while someone types. Without an answer the form shows, because the
 * server decides again when it is sent.
 */
export function useSignupPaused(): { checking: boolean; paused: boolean } {
  const gateway = useAccountGateway();
  const status = useQuery({
    queryKey: ['signup-paused'],
    queryFn: ({ signal }) => gateway.signupPaused(signal),
    gcTime: 0,
    staleTime: Infinity,
    networkMode: 'always',
    refetchOnWindowFocus: false,
    retry: false,
  });
  return { checking: status.isPending, paused: status.data === true };
}
