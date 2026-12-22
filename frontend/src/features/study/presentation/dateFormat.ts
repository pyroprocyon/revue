import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';

/** Building a formatter for each row took about 90 ms of every letter typed in a search of 100 tests at 6x CPU. */
export function dateFormat(parts: Intl.DateTimeFormatOptions) {
  let format: Intl.DateTimeFormat | undefined;
  return (date: string) => {
    format ??= new Intl.DateTimeFormat('en', { ...parts, timeZone: REVIEW_TIME_ZONE });
    return format.format(new Date(`${date}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`));
  };
}
