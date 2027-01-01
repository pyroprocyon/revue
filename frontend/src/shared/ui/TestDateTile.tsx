import './test-date-tile.css';
import { dateFormat } from '../product/dateFormat';

const monthText = dateFormat({ month: 'short' });
const dayOfMonthText = dateFormat({ day: 'numeric' });
const fullDateText = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });

export function TestDateTile({ date }: Readonly<{ date: string }>) {
  return (
    <time dateTime={date} className="test-date-tile">
      <span className="sr-only">{fullDateText(date)}</span>
      <span aria-hidden="true">{monthText(date)}</span>
      <b aria-hidden="true">{dayOfMonthText(date)}</b>
    </time>
  );
}
