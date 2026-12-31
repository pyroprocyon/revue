import '../ace-finishes.css';
import '../aces.css';
import '../royal-card.css';
import './story-colors.css';
import './story.css';
import { useLayoutEffect, useState } from 'react';
import { HomeLink } from '../../../../shared/ui/HeaderLinks';
import { PageLayout } from '../../../../shared/ui/PageLayout';
import { useRepeatedTapGuard } from '../../../../shared/ui/useRepeatedTapGuard';
import { CollectionScreen } from './CollectionScreen';
import { EndingScreen, type StoryEnding } from './EndingScreen';
import { ExampleSchedule } from './ExampleSchedule';
import { OpeningScreen } from './OpeningScreen';
import { QuestionScreen } from './QuestionScreen';
import { RoyalsScreen } from './RoyalsScreen';
import { StoryNavigation } from './StoryNavigation';
import { hasCaughtJoker, type StoryScreen } from './storyScreens';
import { useScreenChange, type ShownScreen } from './useScreenChange';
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
          <ExampleSchedule screen={shown.screen} />
          <ScreenContent
            shown={shown}
            isLeaving={isLeaving}
            go={(next) => unlessLeaving(() => open(next))}
            hand={hand}
            ending={ending}
            caughtJoker={hasCaughtJoker(path)}
          />
        </div>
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

type ScreenContentProps = Readonly<{
  shown: ShownScreen;
  isLeaving: boolean;
  go: (screen: StoryScreen) => void;
  hand: ReturnType<typeof useSampleHand>;
  ending: StoryEnding;
  caughtJoker: boolean;
}>;

function ScreenContent({ shown, isLeaving, go, hand, ending, caughtJoker }: ScreenContentProps) {
  const { screen, from, travelsFrom } = shown;
  switch (screen) {
    case 'opening':
      return <OpeningScreen go={go} />;
    case 'faceDown':
    case 'firstAce':
    case 'collection':
      return <CollectionScreen go={go} screen={screen} isLeaving={isLeaving} {...hand} travelsFrom={travelsFrom} />;
    case 'royals':
      return <RoyalsScreen go={go} />;
    case 'ending':
      return <EndingScreen ending={ending} caughtJoker={caughtJoker} />;
    default:
      return <QuestionScreen key={screen} screen={screen} from={from} go={go} />;
  }
}
