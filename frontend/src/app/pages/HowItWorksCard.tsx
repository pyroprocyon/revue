import { ArrowRight } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Link } from 'react-router';
import { HeartMark } from '../../features/study/presentation/RevueHeart';
import { HOW_IT_WORKS_PATH } from '../../shared/navigation/paths';

export function HowItWorksCard({ bringIn }: Readonly<{ bringIn: (card: HTMLElement) => boolean }>) {
  function openOrBringIn(event: MouseEvent<HTMLAnchorElement>) {
    const pressedWithPointer = event.detail > 0;
    const wasCutOff = bringIn(event.currentTarget);
    if (wasCutOff && pressedWithPointer) event.preventDefault();
  }

  return (
    <div className="landing-card-turn">
      <span aria-hidden="true" className="landing-card-glow rounded-card" />
      <Link
        to={HOW_IT_WORKS_PATH}
        draggable={false}
        onClick={openOrBringIn}
        className="pressable landing-card-face landing-invitation rounded-card"
      >
        <span aria-hidden="true" className="landing-invitation-edge" />
        <span aria-hidden="true" className="landing-invitation-face" />
        <HeartMark className="landing-invitation-heart" />
        <span aria-hidden="true" className="landing-invitation-light" />
        <span className="landing-card-text">
          <span className="landing-invitation-title">Cards you can’t buy.</span>
          <span className="landing-card-reason">See how you earn them.</span>
          <span className="landing-card-action">
            How it works
            <ArrowRight aria-hidden="true" size={20} className="shrink-0" />
          </span>
        </span>
      </Link>
    </div>
  );
}
