type NextReviewPanelProps = {
  label: string;
  when: string;
  note: string;
};

/** The coral-tinted "comes back" panel with a small calendar, on the landing page's sample card. */
export function NextReviewPanel({ label, when, note }: Readonly<NextReviewPanelProps>) {
  return (
    <div className="landing-sample-schedule flex flex-wrap items-center justify-between gap-2 rounded-control bg-highlight-soft">
      <div className="min-w-0 flex-[1_1_8ch]">
        <p className="text-[0.8125rem] leading-tight font-bold">{label}</p>
        <p className="landing-sample-interval leading-tight font-extrabold tracking-tight">{when}</p>
        <p className="text-[0.8125rem] leading-tight text-muted">{note}</p>
      </div>
      <CalendarArt />
    </div>
  );
}

const CALENDAR_COLUMNS = 4;
const CALENDAR_DAY_COUNT = 12;
const REVIEW_DAY_INDEX = 7;
const CALENDAR_DAYS = Array.from({ length: CALENDAR_DAY_COUNT }, (_, day) => ({
  x: 14 + (day % CALENDAR_COLUMNS) * 16,
  y: 34 + Math.floor(day / CALENDAR_COLUMNS) * 13,
  isReviewDay: day === REVIEW_DAY_INDEX,
}));

function CalendarArt() {
  return (
    <svg aria-hidden="true" viewBox="0 0 88 80" fill="none" className="landing-sample-calendar h-auto shrink-0">
      <rect x="3" y="9" width="82" height="68" rx="10" className="fill-surface stroke-ink" strokeWidth="3" />
      <path d="M3 25h82M24 3v12M64 3v12" className="stroke-ink" strokeWidth="3" strokeLinecap="round" />
      {CALENDAR_DAYS.map((day) => (
        <rect
          key={`${day.x}-${day.y}`}
          x={day.x}
          y={day.y}
          width="12"
          height="9"
          rx="2"
          className={day.isReviewDay ? 'fill-highlight stroke-ink' : 'fill-line'}
          strokeWidth={day.isReviewDay ? 1.5 : 0}
        />
      ))}
    </svg>
  );
}
