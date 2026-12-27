import { textButton } from '../../../../shared/ui/buttonStyles';
import { useRepeatedTapGuard } from '../../../../shared/ui/useRepeatedTapGuard';

type StoryNavigationProps = Readonly<{ goBack?: () => void; skip?: () => void }>;

/** On the last screen Back takes the place of Skip, so a double tap on either one must not also press the other. */
export function StoryNavigation({ goBack, skip }: StoryNavigationProps) {
  const tapGuard = useRepeatedTapGuard(skip ? 'Skip on the right' : 'Back on the right');
  return (
    <div className="story-navigation" {...tapGuard}>
      {goBack && (
        <button type="button" className={textButton} onClick={goBack}>
          Back
        </button>
      )}
      {skip && (
        <button type="button" className={textButton} onClick={skip}>
          Skip
        </button>
      )}
    </div>
  );
}
