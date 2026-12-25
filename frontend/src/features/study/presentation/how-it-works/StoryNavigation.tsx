import { textButton } from '../../../../shared/ui/buttonStyles';

type StoryNavigationProps = Readonly<{ goBack?: () => void; skip?: () => void }>;

/** Skip keeps its space on the last screen, so Back never moves under a finger that taps it twice. */
export function StoryNavigation({ goBack, skip }: StoryNavigationProps) {
  return (
    <div className="story-navigation">
      {goBack && (
        <button type="button" className={textButton} onClick={goBack}>
          Back
        </button>
      )}
      {skip ? (
        <button type="button" className={textButton} onClick={skip}>
          Skip
        </button>
      ) : (
        <span aria-hidden="true" className={`invisible ${textButton}`}>
          Skip
        </span>
      )}
    </div>
  );
}
