import { CollectionScreen } from './CollectionScreen';
import { EndingScreen, type StoryEnding } from './EndingScreen';
import { ExampleSchedule } from './ExampleSchedule';
import { OpeningScreen } from './OpeningScreen';
import { QuestionScreen } from './QuestionScreen';
import { RoyalsScreen } from './RoyalsScreen';
import type { StoryScreen } from './storyScreens';
import type { ShownScreen } from './useScreenChange';

export type SampleHand = Readonly<{
  index: number;
  setIndex: (index: number) => void;
  hasSeenAll: boolean;
  setHasSeenAll: (hasSeenAll: boolean) => void;
}>;

type ScreenContentProps = Readonly<{
  shown: ShownScreen;
  isLeaving: boolean;
  go: (screen: StoryScreen) => void;
  hand: SampleHand;
  ending: StoryEnding;
  caughtJoker: boolean;
  royalsLightUpAtOnce?: boolean;
}>;

export function ScreenContent(props: ScreenContentProps) {
  return (
    <>
      <ExampleSchedule screen={props.shown.screen} />
      <Screen {...props} />
    </>
  );
}

function Screen({ shown, isLeaving, go, hand, ending, caughtJoker, royalsLightUpAtOnce = false }: ScreenContentProps) {
  const { screen, from, travelsFrom } = shown;
  switch (screen) {
    case 'opening':
      return <OpeningScreen go={go} />;
    case 'faceDown':
    case 'firstAce':
    case 'collection':
      return <CollectionScreen go={go} screen={screen} isLeaving={isLeaving} {...hand} travelsFrom={travelsFrom} />;
    case 'royals':
      return <RoyalsScreen go={go} lightsUpAtOnce={royalsLightUpAtOnce} />;
    case 'ending':
      return <EndingScreen ending={ending} caughtJoker={caughtJoker} />;
    default:
      return <QuestionScreen key={screen} screen={screen} from={from} go={go} />;
  }
}
