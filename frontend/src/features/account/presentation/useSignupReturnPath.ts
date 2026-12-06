import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { pathWithReturnTo } from '../../../shared/navigation/paths';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';

export function useSignupReturnPath(canonicalize = true) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const returnTo = safeAccountReturnPath(new URLSearchParams(search).get('returnTo'));
  const canonical = pathWithReturnTo(pathname, returnTo);
  useEffect(() => {
    if (canonicalize && (hash || pathname + search !== canonical)) {
      void navigate(canonical, { replace: true, state });
    }
  }, [canonical, canonicalize, hash, navigate, pathname, search, state]);
  return returnTo;
}
