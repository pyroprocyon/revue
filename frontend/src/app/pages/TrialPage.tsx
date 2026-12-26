import { httpPublicContent } from '../../features/catalog/infrastructure/httpPublicContent';
import { TrialSaveOffer } from '../../features/catalog/presentation/TrialSaveOffer';
import { TrialPage as StudyTrialPage } from '../../features/study/presentation/TrialPage';

export function TrialPage() {
  return <StudyTrialPage reader={httpPublicContent} SaveOffer={TrialSaveOffer} />;
}
