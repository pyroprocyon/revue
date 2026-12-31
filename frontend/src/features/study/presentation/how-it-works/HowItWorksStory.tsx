import '../ace-finishes.css';
import '../aces.css';
import '../royal-card.css';
import './story-colors.css';
import './story.css';
import { useLayoutEffect, useState } from 'react';
import { HomeLink } from '../../../../shared/ui/HeaderLinks';
import { PageLayout } from '../../../../shared/ui/PageLayout';
import { useRepeatedTapGuard } from '../../../../shared/ui/useRepeatedTapGuard';
import type { StoryEnding } from './EndingScreen';
import { ScreenContent } from './ScreenContent';
import { ScreensDrawnAhead } from './ScreensDrawnAhead';
import { StoryNavigation } from './StoryNavigation';
import { hasCaughtJoker } from './storyScreens';
import { useScreenChange } from './useScreenChange';
import { useStoryPath } from './useStoryPath';
import { useWaitForAnimations } from './useWaitForAnimations';

export function HowItWorksStory({ ending }: Readonly<{ ending: StoryEnding }>) {
  const { path, screen, open, goBack } = useStoryPath();
  const { storyRef, veilRef, shown, isLeaving } = useScreenChange(screen);
  const hand = useSampleHand();
  const step = `${shown.screen} ${hand.hasSeenAll}`;
  const tapGuard = useRepeatedTapGuard(step);
  useWaitForAnimations(storyRef, step);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [shown]);

  function unlessLeaving(action: () => void) {
    if (!isLeaving) action();
  }

  return (
    <>
      <PageLayout
        top={
          <>
            <HomeLink />
            <StoryNavigation
              goBack={path.length > 1 ? () => unlessLeaving(goBack) : undefined}
              skip={screen === 'ending' ? undefined : () => unlessLeaving(() => open('ending'))}
            />
          </>
        }
      >
        <div ref={storyRef} className="story" data-screen={shown.screen} {...tapGuard}>
          <ScreenContent
            shown={shown}
            isLeaving={isLeaving}
            go={(next) => unlessLeaving(() => open(next))}
            hand={hand}
            ending={ending}
            caughtJoker={hasCaughtJoker(path)}
          />
        </div>
        <ScreensDrawnAhead
          storyRef={storyRef}
          current={shown.screen}
          isLeaving={isLeaving}
          hasSeenAll={hand.hasSeenAll}
          ending={ending}
        />
      </PageLayout>
      <div ref={veilRef} aria-hidden="true" className="story-veil" />
    </>
  );
}

/** Kept here, so the hand is as the visitor left it when they come back to it. */
function useSampleHand() {
  const [index, setIndex] = useState(0);
  const [hasSeenAll, setHasSeenAll] = useState(false);
  return { index, setIndex, hasSeenAll, setHasSeenAll };
}
