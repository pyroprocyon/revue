import { DrawnAhead } from '../../features/study/presentation/DrawnAhead';
import type { ExamPictureProps } from '../../features/study/presentation/LinkedExamOffer';
import { pageModule } from '../../shared/navigation/usePageModule';

const { usePageModule: useLinkedExamPicture } = pageModule(
  () =>
    import('../../features/study/presentation/LinkedExamOffer').then(
      ({ LinkedExamOfferPicture }) => LinkedExamOfferPicture,
    ),
  { retryOnError: true },
);

/** Before the copy is saved, because the sheet opens as soon as it is. */
export function SavedCopyExamAhead(props: ExamPictureProps) {
  const picture = useLinkedExamPicture();
  if (!picture || 'error' in picture) return null;
  return <DrawnAhead drawings={[{ name: 'exam sheet', content: <picture.component {...props} />, rare: true }]} />;
}
