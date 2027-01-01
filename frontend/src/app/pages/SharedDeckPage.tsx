import { httpAccount } from '../../features/account/infrastructure/httpAccount';
import { httpDecks } from '../../features/catalog/infrastructure/httpDecks';
import { reportDeck } from '../../features/catalog/infrastructure/httpDeckReports';
import { httpPublicContent } from '../../features/catalog/infrastructure/httpPublicContent';
import { SharedDeckPage as StudySharedDeckPage } from '../../features/study/presentation/SharedDeckPage';
import { preloadSavedCopyExam } from './SavedCopyExam';
import { SavedCopyExamAhead } from './SavedCopyExamAhead';

function saveCopy(code: string) {
  preloadSavedCopyExam();
  return httpDecks.saveCopy(code);
}

export function SharedDeckPage() {
  return (
    <StudySharedDeckPage
      reader={httpPublicContent}
      saveCopy={saveCopy}
      reportDeck={reportDeck}
      readSignupPaused={httpAccount.signupPaused}
      ExamOfferAhead={SavedCopyExamAhead}
    />
  );
}
