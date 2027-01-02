import { examOfTopic, nextExams, type ExamOverview } from '../application/exams';
import { examByDayText } from './examPresentation';
import type { TodayTopic } from './reviewPresentation';

export type ExamsRead = Readonly<{
  exams: ExamOverview | undefined;
  firstExamsLoad: boolean;
  /** False when there is no sky, or large text hides its words. */
  skyNamesExams: boolean;
}>;

/** The one test whose name stands in the sky. Tests on the same day share that place, so none of them counts. */
function skyExam({ exams, skyNamesExams }: ExamsRead) {
  if (!exams || !skyNamesExams) return undefined;
  const [nearest, ...sameDay] = nextExams(exams.exams);
  return sameDay.length === 0 ? nearest : undefined;
}

/** False for a topic of another test, so a note about the sky's test beside that topic needs the name. */
export function isAboutSkyExam(read: ExamsRead, topic: TodayTopic | undefined) {
  const named = skyExam(read);
  if (!read.exams || !named) return false;
  return !topic?.examName || examOfTopic(read.exams, topic) === named;
}

const TYPICAL_EXAM = { type: 'EXAM', daysLeft: 1 } as const;

/**
 * Names a topic's test, or says only its day when the sky already names it. A long name also pushes the main button
 * under the navigation on short phones, so they can ask for the day every time. The exams can load after the topics, so
 * until then invisible words of a typical length keep their place.
 */
export function topicExamWords(topic: TodayTopic, read: ExamsRead, alwaysSaysDay = false) {
  const { exams, firstExamsLoad, skyNamesExams } = read;
  if (firstExamsLoad && (alwaysSaysDay || skyNamesExams)) {
    return { words: examByDayText(TYPICAL_EXAM), holdsPlace: true };
  }
  const exam = exams && examOfTopic(exams, topic);
  const saysDay = exam && (alwaysSaysDay || exam === skyExam(read));
  return { words: saysDay ? examByDayText(exam) : (topic.examName ?? ''), holdsPlace: false };
}
