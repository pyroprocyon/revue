import { useLocation, useNavigate } from 'react-router';
import { HOW_IT_WORKS_PATH } from '../../../../shared/navigation/paths';
import { routeState } from '../../../../shared/navigation/routeState';
import { isStoryScreen, type StoryScreen } from './storyScreens';

const START: readonly StoryScreen[] = ['opening'];

/** Each screen is an entry in the browser's history, so its Back button goes one screen back too. */
export function useStoryPath() {
  const navigate = useNavigate();
  const { storyPath } = routeState(useLocation());
  const path = storyPath?.length && storyPath.every(isStoryScreen) ? storyPath : START;
  return {
    path,
    screen: path.at(-1) ?? 'opening',
    open: (screen: StoryScreen) => void navigate(HOW_IT_WORKS_PATH, { state: { storyPath: [...path, screen] } }),
    goBack: () => void navigate(-1),
  };
}
