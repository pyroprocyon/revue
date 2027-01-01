import { httpExams } from '../../features/study/infrastructure/httpExams';
import { ExamProvider } from '../../features/study/presentation/ExamProvider';
import type { LinkedExamOfferProps } from '../../features/study/presentation/LinkedExamOffer';
import { pageModule } from '../../shared/navigation/usePageModule';

const { usePageModule: useLinkedExamOffer, preload } = pageModule(
  () => import('../../features/study/presentation/LinkedExamOffer').then(({ LinkedExamOffer }) => LinkedExamOffer),
  { retryOnError: true },
);

/** Loads the sheet while the copy is being saved, so it opens together with the new deck. */
export function preloadSavedCopyExam() {
  void preload().catch(() => undefined);
}

/** The copy is saved either way, so a sheet that can't load is left out. */
export function SavedCopyExam(props: LinkedExamOfferProps) {
  const offer = useLinkedExamOffer();
  if (!offer || 'error' in offer) return null;
  return (
    <ExamProvider gateway={httpExams}>
      <offer.component {...props} />
    </ExamProvider>
  );
}
