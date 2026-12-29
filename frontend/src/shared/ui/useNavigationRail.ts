import { useLayoutEffect, useState } from 'react';

const RAIL_MIN_WIDTH_REM = 64;

/**
 * Follows the page's width without its scrollbar, as the workspace container queries in index.css do. A media query
 * counts the scrollbar, so it only fills in until the first measurement, which comes before the first paint.
 */
export function useNavigationRail() {
  const [hasRail, setHasRail] = useState(
    () => window.matchMedia?.(`(width >= ${RAIL_MIN_WIDTH_REM}rem)`).matches ?? false,
  );
  useLayoutEffect(() => {
    const measure = () => setHasRail(pageFitsRail());
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return hasRail;
}

function pageFitsRail() {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return document.body.getBoundingClientRect().width >= RAIL_MIN_WIDTH_REM * rem;
}
