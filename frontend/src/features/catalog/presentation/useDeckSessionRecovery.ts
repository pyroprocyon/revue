import { useLocation } from 'react-router';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';
import { LIBRARY_PATH } from '../../../shared/navigation/paths';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';

export function useDeckSessionRecovery() {
  const { pathname, search } = useLocation();
  const redirect = useSessionExpiredRedirect();
  const returnTo = safeAccountReturnPath(pathname + search) ?? safeAccountReturnPath(pathname) ?? LIBRARY_PATH;
  return { returnTo, redirect };
}
