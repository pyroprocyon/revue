type Sun = { light: 'sun'; id: string; name: string; orbY: number };
/** The shadow has moved this far off the moon, and to which side. A full moon has none. */
type Moon = { light: 'moon'; id: string; name: string; orbY: number; shadowX: number | null };
export type DayHour = Sun | Moon;

/** One day and one night. Both lights rise from a low point and return to it, so the last hour leads into the first. */
const HOURS: readonly DayHour[] = [
  { light: 'sun', id: 'first-light', name: 'First Light', orbY: 96 },
  { light: 'sun', id: 'sunrise', name: 'Sunrise', orbY: 87 },
  { light: 'sun', id: 'morning', name: 'Morning', orbY: 78 },
  { light: 'sun', id: 'bright-sky', name: 'Bright Sky', orbY: 71 },
  { light: 'sun', id: 'high-noon', name: 'High Noon', orbY: 66 },
  { light: 'sun', id: 'snack-time', name: 'Snack Time', orbY: 71 },
  { light: 'sun', id: 'golden-hour', name: 'Golden Hour', orbY: 80 },
  { light: 'sun', id: 'sunset', name: 'Sunset', orbY: 95 },
  { light: 'moon', id: 'blue-hour', name: 'Blue Hour', orbY: 95, shadowX: 11 },
  { light: 'moon', id: 'nightfall', name: 'Nightfall', orbY: 82, shadowX: 25 },
  { light: 'moon', id: 'starlight', name: 'Starlight', orbY: 72, shadowX: 42 },
  { light: 'moon', id: 'full-moon', name: 'Full Moon', orbY: 66, shadowX: null },
  { light: 'moon', id: 'quiet-hours', name: 'Quiet Hours', orbY: 72, shadowX: -42 },
  { light: 'moon', id: 'moonset', name: 'Moonset', orbY: 82, shadowX: -25 },
  { light: 'moon', id: 'almost-dawn', name: 'Almost Dawn', orbY: 95, shadowX: -11 },
];

const HORIZONS = ['hills', 'sea', 'mayon', 'chocolate-hills', 'palms', 'city', 'mountains'] as const;
export type Horizon = (typeof HORIZONS)[number];

/** Each study day shows the next hour, and each full loop of the hours moves to the next horizon. */
export function dayCardScene(day: number): { hour: DayHour; horizon: Horizon } {
  const daysBefore = day - 1;
  const loopsBefore = Math.floor(daysBefore / HOURS.length);
  return { hour: HOURS[daysBefore % HOURS.length], horizon: HORIZONS[loopsBefore % HORIZONS.length] };
}
