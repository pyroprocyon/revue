export const TRIAL_CARD_COUNT = 5;
export const REVIEW_BATCH_SIZE = 5;
export const DAILY_NEW_CARD_LIMITS = [10, 20] as const;
export type DailyNewCardLimit = (typeof DAILY_NEW_CARD_LIMITS)[number];
export const REVIEW_TIME_ZONE = 'Asia/Manila';
export const REVIEW_TIME_ZONE_OFFSET = '+08:00';

let studyDate: Intl.DateTimeFormat | undefined;

/** The study day at that time, such as "2026-12-29". */
export function studyDayAt(time: number) {
  studyDate ??= new Intl.DateTimeFormat('en-CA', {
    timeZone: REVIEW_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return studyDate.format(time);
}

export function untilNextStudyDay() {
  const now = new Date();
  const midnight = new Date(`${studyDayAt(now.getTime())}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`);
  midnight.setUTCDate(midnight.getUTCDate() + 1);
  return midnight.getTime() - now.getTime();
}
