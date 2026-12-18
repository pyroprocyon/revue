export function ExamDaysLeft({ daysLeft }: Readonly<{ daysLeft: number }>) {
  if (daysLeft <= 1) return <b className="font-semibold text-ink">{daysLeft === 1 ? 'Tomorrow' : 'Today'}</b>;
  return (
    <>
      <b className="font-semibold text-ink tabular-nums">{daysLeft} days</b> left
    </>
  );
}
