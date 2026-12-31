import { HOME_PATH, SETS_PATH } from '../navigation/paths';
import { readTag, rememberInTab, tabMemory } from './linkSource';

type Step = 'open' | 'trial_start' | 'trial_finish';
type StepReport = { step: Step; reviewer: string; from: string };

export const NO_REVIEWER = '';
const SHARED_DECK_TAG = 'deck';
const STEP_COUNTS_PATH = '/api/v1/step-counts';
const PAGES_WITHOUT_REVIEWER: ReadonlySet<string> = new Set([HOME_PATH, SETS_PATH]);

let landingPath: string | undefined;
let visitorSignedIn: boolean | undefined;
let heldReports: StepReport[] = [];

/** Call it before the router starts, because some pages drop the query. */
export function noteLandingPage({ pathname, search }: Pick<Location, 'pathname' | 'search'>) {
  landingPath = pathname;
  const tag = readTag(search);
  if (!tag) return;
  rememberInTab({ tag });
  if (PAGES_WITHOUT_REVIEWER.has(pathname)) whenVisible(() => report('open', NO_REVIEWER));
}

export function noteReviewerShown(reviewer: string, pathname: string) {
  rememberInTab({ reviewer });
  if (pathname === landingPath) whenVisible(() => report('open', reviewer));
}

/** Counts a student's shared deck by its tag alone, because its code would point at one student. */
export function noteSharedDeckShown(pathname: string) {
  rememberInTab({ tag: SHARED_DECK_TAG, reviewer: NO_REVIEWER });
  if (pathname === landingPath) whenVisible(() => report('open', NO_REVIEWER));
}

export function countTrialStart(reviewer: string) {
  report('trial_start', reviewer);
}

export function countTrialFinish(reviewer: string) {
  report('trial_finish', reviewer);
}

/** Only signed-out visitors count. Until the session check answers, which it may never do, their steps are held. */
export function noteVisitorSession(signedIn: boolean | undefined) {
  visitorSignedIn = signedIn;
  if (signedIn === undefined) return;
  const reports = heldReports;
  heldReports = [];
  if (!signedIn) reports.forEach(sendOnce);
}

function whenVisible(count: () => void) {
  if (document.visibilityState === 'visible') {
    count();
    return;
  }
  document.addEventListener('visibilitychange', () => whenVisible(count), { once: true });
}

function report(step: Step, reviewer: string) {
  const stepReport = { step, reviewer, from: tabMemory().tag ?? '' };
  if (visitorSignedIn === undefined) heldReports.push(stepReport);
  else if (!visitorSignedIn) sendOnce(stepReport);
}

function sendOnce(stepReport: StepReport) {
  const { counted = [] } = tabMemory();
  const mark = Object.values(stepReport).join(' ');
  if (counted.includes(mark)) return;
  rememberInTab({ counted: [...counted, mark] });
  // The shared request code would treat this as a saved change and make other tabs load their data again.
  void fetch(STEP_COUNTS_PATH, { method: 'POST', body: new URLSearchParams(stepReport), keepalive: true }).catch(
    () => undefined,
  );
}
