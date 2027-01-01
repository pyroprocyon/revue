import './study-page.css';
import type { ComponentProps, ReactNode } from 'react';
import { BackButton } from '../../../shared/ui/HeaderLinks';
import { StudyLayout } from '../../../shared/ui/StudyLayout';
import { FlashCard } from './FlashCard';
import { RatingButtons } from './RatingButtons';
import type { Rating } from './ratings';
import { StudySessionHeading } from './ReviewHeading';

type TrialHeaderProps = Readonly<{ title: string; exitPath: string }>;

export function TrialHeader({ title, exitPath }: TrialHeaderProps) {
  return (
    <StudySessionHeading
      kind="trial"
      title={title}
      subtitle="Trial · Progress isn’t saved"
      action={<BackButton label="Exit trial" fallbackPath={exitPath} className="trial-exit" />}
    />
  );
}

type TrialScreenProps = TrialHeaderProps &
  Readonly<{
    card: ComponentProps<typeof FlashCard>['card'] & { key: string };
    publisherName: string | null;
    position: { index: number; total: number };
    onRate: (rating: Rating) => void;
    /** The end of this trial with made-up ratings, to draw while the student reads. */
    resultAhead: ReactNode;
  }>;

/** One card of a trial, the same for a published reviewer and a classmate's deck. */
export function TrialScreen({ title, exitPath, card, publisherName, position, onRate, resultAhead }: TrialScreenProps) {
  return (
    <StudyLayout top={<TrialHeader title={title} exitPath={exitPath} />} trial>
      <h1 className="sr-only">Try {position.total} cards</h1>
      <div data-trial className="review-flow loading-reveal pt-(--review-card-top-gap) pb-4 sm:pb-6">
        {/* A new key per card, so each card starts on its front instead of turning back over. */}
        <FlashCard
          key={card.key}
          card={card}
          publisherName={publisherName}
          position={position}
          ratingControls={<RatingButtons onRate={onRate} />}
          drawnNext={[
            { name: 'result', content: resultAhead },
            { name: 'result light', content: resultAhead },
          ]}
        />
      </div>
    </StudyLayout>
  );
}
