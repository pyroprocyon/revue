import { httpPublicContent } from '../../features/catalog/infrastructure/httpPublicContent';
import { SharedDeckPage as StudySharedDeckPage } from '../../features/study/presentation/SharedDeckPage';

export function SharedDeckPage() {
  return <StudySharedDeckPage reader={httpPublicContent} />;
}
