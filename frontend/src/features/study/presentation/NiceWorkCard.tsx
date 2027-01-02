import './nice-work-colors.css';
import './nice-work.css';
import { useId, type AnimationEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { accentSecondaryButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { useNextScreenTapGuard } from './cardTaps';
import { FireworksSky } from './FireworksSky';
import { nextReviewText } from './reviewPresentation';
import { fireworksWereShown, rememberFireworks } from './shownFireworks';
import { useEntranceMotion } from './useEntranceMotion';

type NiceWorkCardProps = Readonly<{
  username: string;
  /** The study day just finished. An older server doesn't send it, and then the fireworks stay still. */
  day: number | null;
  message?: ReactNode;
  hasLongNames?: boolean;
  nextReviewDate: string | null;
  action: Readonly<{ to: string; label: string; startsCards: boolean; describedByMessage: boolean }>;
}>;

export function NiceWorkCard({ username, day, message, hasLongNames, nextReviewDate, action }: NiceWorkCardProps) {
  const heading = useId();
  const messageId = useId();
  const tapGuard = useNextScreenTapGuard();
  const { playing, endFireworks } = useFireworks(username, day);
  return (
    <section
      aria-labelledby={heading}
      className="nice-work rounded-card shadow-raised"
      data-has-message={message ? '' : undefined}
      data-has-long-names={hasLongNames || undefined}
      {...tapGuard}
    >
      <FireworksSky day={day ?? 1} playing={playing} onAnimationEnd={endFireworks} />
      <div className="nice-work-words">
        <h2 id={heading} className="text-title-sm font-bold tracking-tight short-phone:text-section">
          Nice work today!
        </h2>
        {message && (
          <p id={messageId} className="nice-work-message text-label text-pretty">
            {message}
          </p>
        )}
        {nextReviewDate && (
          <p className="nice-work-review text-body">
            <span>Next review</span>
            <time dateTime={nextReviewDate} className="font-bold">
              {nextReviewText(nextReviewDate)}
            </time>
          </p>
        )}
        <Link
          to={action.to}
          aria-describedby={action.describedByMessage ? messageId : undefined}
          className={action.startsCards ? indigoGlassButton : accentSecondaryButton}
        >
          {action.label}
        </Link>
      </div>
    </section>
  );
}

function useFireworks(username: string, day: number | null) {
  const { moving, endMotion } = useEntranceMotion(() => day !== null && !fireworksWereShown(username, day));

  function endFireworks(event: AnimationEvent<HTMLElement>) {
    const aFireworkOpens = event.animationName === 'firework-climb';
    if (aFireworkOpens && day !== null) rememberFireworks(username, day);
    endMotion(event);
  }

  return { playing: moving, endFireworks };
}
