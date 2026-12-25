import { Link } from 'react-router';
import type { StoryEnding } from '../../features/study/presentation/how-it-works/EndingScreen';
import { HowItWorksStory } from '../../features/study/presentation/how-it-works/HowItWorksStory';
import { SETS_PATH, TODAY_PATH } from '../../shared/navigation/paths';
import { usePublicSession } from '../../shared/navigation/publicSession';
import { indigoGlassButton } from '../../shared/ui/buttonStyles';

const FOR_A_GUEST: StoryEnding = {
  text: 'Try some questions. With a free account, the ones you remember for weeks become Aces.',
  link: (
    <Link to={SETS_PATH} className={indigoGlassButton}>
      Browse reviewers
    </Link>
  ),
};
const FOR_A_LEARNER: StoryEnding = {
  text: 'The questions you remember for weeks become Aces.',
  link: (
    <Link to={TODAY_PATH} className={indigoGlassButton}>
      Go to Today
    </Link>
  ),
};

export function HowItWorksPage() {
  return <HowItWorksStory ending={usePublicSession() === 'signed-in' ? FOR_A_LEARNER : FOR_A_GUEST} />;
}
