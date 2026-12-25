import { useEffect, useState, type FunctionComponent } from 'react';
import type { DayCardFinish } from './dayCardFinish';

export type DayCardArt = FunctionComponent<DayCardFinish>;

let downloaded: DayCardArt | undefined;
let request: Promise<DayCardArt> | undefined;

/**
 * The first question shows before this download starts, because only the finish needs the day card. A failed download
 * isn't tried again on this page: Vite skips a stylesheet that failed once, so a second try would show an unstyled card.
 */
export function downloadDayCard(): Promise<DayCardArt> {
  request ??= import('./DayCardStage').then(({ DayCardStage }) => (downloaded = DayCardStage));
  return request;
}

export function useDayCardArt(needed: boolean) {
  const [Art, setArt] = useState<DayCardArt | undefined>(() => downloaded);
  const [failed, setFailed] = useState(false);
  const downloading = needed && !Art && !failed;
  useEffect(() => {
    if (!downloading) return;
    downloadDayCard().then(
      (component) => setArt(() => component),
      () => setFailed(true),
    );
  }, [downloading]);
  return { Art, downloading };
}
