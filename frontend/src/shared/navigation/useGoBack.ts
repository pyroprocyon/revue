import { useLocation, useNavigate } from 'react-router';

/**
 * Goes back one page, like the phone's back gesture. On the first page of a visit, such as a page
 * opened from a shared link, there is nothing to go back to, so it opens `fallbackPath` instead.
 */
export function useGoBack(fallbackPath: string) {
  const navigate = useNavigate();
  // React Router gives the first page of a visit the key "default".
  const isFirstPage = useLocation().key === 'default';
  return () => void (isFirstPage ? navigate(fallbackPath) : navigate(-1));
}
