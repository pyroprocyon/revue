import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { ACCOUNT_PROFILE_PATH } from '../../../shared/http/collectionReadPaths';
import { PUBLIC_SESSION_PATH } from '../../../shared/http/publicReadPaths';
import { readRetryingUnavailable } from '../../../shared/http/readRetryingUnavailable';
import {
  AccountDeletionPendingError,
  AccountRateLimitedError,
  InviteCodeError,
  RequestUnconfirmedError,
  SignupInviteRequiredError,
  SignupPausedError,
  type AccountGateway,
  type AccountProfile,
  type AccountRetryDeadline,
  type CodeLimit,
  type CodeResendResult,
  type DeletionCancelResult,
  type DeletionRequestResult,
  type EmailCancelResult,
  type EmailConfirmResult,
  type EmailProposalResult,
  type EmailRemovalResult,
  type NetworkLimit,
  type NewPassword,
  type PasswordChangeResult,
  type PasswordRequestRefusal,
  type PasswordReset,
  type PasswordResetResult,
  type RecoveryEmail,
  type ResetCodeResult,
  type ResetRefusal,
  type SessionRefusal,
  type Signup,
  type StudySettings,
} from '../application/account';
import { deadlineAfter } from '../application/retryDeadline';
import { SignupCheckError } from '../application/signupCheck';
import { signupConsentVersions } from '../application/signupConsent';
import { signupSource } from '../../../shared/funnel/linkSource';
import { DAILY_NEW_CARD_LIMITS } from '../../../shared/product/studyRules';
import {
  csrfToken,
  forgetCsrfToken,
  inviteCsrfToken,
  isOutdatedPageRefusal,
  prepareCsrfToken,
  reportOutdatedPage,
  sameOriginPublicRead,
  sameOriginRequest,
  sameOriginWrite,
} from '../../../shared/http/sameOriginRequest';
import { startTurnstile } from './turnstile';

const SESSION_CHECK_FAILED = 'We could not check your session. Please try again.';
const ACCOUNT_LOAD_FAILED = 'We could not load your account. Please try again.';
const REQUEST_UNCONFIRMED = 'We could not confirm the request. Check your connection, then try signing in.';
const STUDY_SETTINGS_PATH = '/api/v1/me/study-settings';
const REGISTER_PATH = '/api/v1/auth/register';
const SIGN_IN_PATH = '/api/v1/auth/login';
const SIGN_OUT_PATH = '/api/v1/auth/logout';
const INVITE_PATH = '/api/v1/auth/invite';
const SIGNUP_STATUS_PATH = '/api/v1/auth/signup';
const PASSWORD_PATH = '/api/v1/me/password';
const PASSWORD_RESET_PATH = '/api/v1/auth/password-reset';
const RECOVERY_EMAIL_PATH = '/api/v1/me/email';
const DELETION_REQUEST_PATH = '/api/v1/me/deletion';
const DELETION_RECOVERY_PATH = '/api/v1/auth/deletion';
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
const REFUSED_AFTER_SIGN_IN_CHANGE: Record<string, string> = {
  [REGISTER_PATH]: 'Your sign-in changed in another tab, so your account wasn’t created. Try again.',
  [SIGN_IN_PATH]: 'Your sign-in changed in another tab. Try signing in again.',
  [SIGN_OUT_PATH]: 'Your sign-in changed in another tab. Try signing out again.',
};

const SIGNUP_CHECK_PROBLEMS = {
  '/problems/signup-check-refused': 'refused',
  '/problems/signup-check-expired': 'expired',
  '/problems/signup-check-unavailable': 'unavailable',
} as const;

function readRetryDeadline(header: string | null): AccountRetryDeadline | null {
  if (!header) return null;
  const delayMs = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  if (Number.isNaN(delayMs) || delayMs <= 0) return null;
  return deadlineAfter(delayMs);
}

async function readStudySettings(response: Response): Promise<StudySettings> {
  if (!response.ok) throw new Error('Study settings request failed');
  const settings = (await response.json()) as Partial<StudySettings> | null;
  const dailyNewCardLimit = DAILY_NEW_CARD_LIMITS.find((limit) => limit === settings?.dailyNewCardLimit);
  if (dailyNewCardLimit === undefined) throw new Error('Invalid study settings response');
  return { dailyNewCardLimit };
}

async function postForm(
  path: string,
  values?: Record<string, string>,
  signal?: AbortSignal,
  tokenRequest = csrfToken(),
): Promise<Response> {
  const { headerName, token } = await tokenRequest;
  return sameOriginRequest(path, {
    method: 'POST',
    headers: { [headerName]: token, ...FORM },
    body: new URLSearchParams(values),
    signal,
  });
}

async function post(path: string, values?: Record<string, string>): Promise<Response> {
  let response: Response;
  try {
    response = await postForm(path, values);
  } catch {
    forgetCsrfToken();
    throw new RequestUnconfirmedError(REQUEST_UNCONFIRMED);
  }
  if (!response.ok) {
    if (response.status === 429) {
      const retryDeadline = readRetryDeadline(response.headers.get('Retry-After'));
      throw new AccountRateLimitedError(retryDeadline, networkLimit(await readProblem(response), retryDeadline));
    }
    if (response.status === 403) {
      forgetCsrfToken();
      if (path === REGISTER_PATH && (await readProblem(response))?.type === '/problems/signup-invite-required') {
        throw new SignupInviteRequiredError('Verify an invite code to create an account.');
      }
      throw new Error(REFUSED_AFTER_SIGN_IN_CHANGE[path] ?? 'Your sign-in changed in another tab. Try again.');
    }
    const problem = await readProblem(response);
    if (problem?.type === '/problems/account-deletion-pending') {
      sessionReplaced();
      throw new AccountDeletionPendingError(problem.detail, problem.username);
    }
    throwIfSignupRefused(problem);
    const Failure = response.status >= 500 ? RequestUnconfirmedError : Error;
    throw new Failure(problem?.detail?.slice(0, 240) ?? 'Please wait a moment and try again.');
  }
  sessionReplaced();
  return response;
}

function throwIfSignupRefused(problem: Problem | null) {
  if (problem?.type === '/problems/signup-paused') throw new SignupPausedError(problem.detail);
  if (!problem?.type || !Object.hasOwn(SIGNUP_CHECK_PROBLEMS, problem.type)) return;
  // The answer that carried this token also says whether the check is on, and that may have changed.
  forgetCsrfToken();
  throw new SignupCheckError(SIGNUP_CHECK_PROBLEMS[problem.type as keyof typeof SIGNUP_CHECK_PROBLEMS], problem.detail);
}

function sessionReplaced() {
  forgetCsrfToken();
  announceSessionChange();
}

type Problem = { type?: string; detail?: string; username?: string; passwordResetHelps?: boolean };

async function readProblem(response: Response): Promise<Problem | null> {
  return (await response.json().catch(() => null)) as Problem | null;
}

function networkLimit(problem: Problem | null, retryDeadline: AccountRetryDeadline | null): NetworkLimit | null {
  if (problem?.type === '/problems/network-busy') {
    return { outcome: 'network-busy', retryDeadline, passwordResetHelps: problem.passwordResetHelps };
  }
  if (problem?.type === '/problems/network-day-limit') return { outcome: 'network-day-limit', retryDeadline };
  return null;
}

async function readPurgeAfter(response: Response): Promise<string> {
  const { purgeAfter } = (await response.json()) as { purgeAfter?: unknown };
  if (typeof purgeAfter !== 'string' || Number.isNaN(Date.parse(purgeAfter))) {
    throw new TypeError('Invalid deletion deadline');
  }
  return purgeAfter;
}

async function requestDeletion(password: string): Promise<DeletionRequestResult> {
  const response = await sameOriginWrite(DELETION_REQUEST_PATH, {
    method: 'POST',
    headers: FORM,
    body: new URLSearchParams({ password }),
  });
  if (response.status === 202) {
    sessionReplaced();
    return { outcome: 'scheduled', purgeAfter: await readPurgeAfter(response) };
  }
  return passwordRequestRefusal(response, await readProblem(response));
}

async function changePassword(passwords: NewPassword): Promise<PasswordChangeResult> {
  const response = await sameOriginWrite(PASSWORD_PATH, {
    method: 'POST',
    headers: FORM,
    body: new URLSearchParams(passwords),
  });
  if (response.status === 204) {
    sessionReplaced();
    return { outcome: 'changed' };
  }
  const problem = await readProblem(response);
  return refusedNewPassword(problem) ?? passwordRequestRefusal(response, problem);
}

function refusedNewPassword(problem: Problem | null) {
  if (problem?.type !== '/problems/password-not-accepted') return null;
  return { outcome: 'not-accepted', reason: problem.detail?.slice(0, 240) ?? 'Choose a different password.' } as const;
}

/** Safe to repeat while the database wakes: the server sends one code a minute, and a second try costs one of five. */
function postReset(
  action: string,
  values: Record<string, string>,
  isWaking: (response: Response) => boolean | Promise<boolean> = isDatabaseWaking,
): Promise<Response> {
  const send = () =>
    sameOriginWrite(`${PASSWORD_RESET_PATH}${action}`, {
      method: 'POST',
      headers: FORM,
      body: new URLSearchParams(values),
    });
  return readRetryingUnavailable(send, undefined, isWaking);
}

async function requestResetCode(name: string): Promise<ResetCodeResult> {
  const response = await postReset('', { name });
  return response.status === 202 ? { outcome: 'accepted' } : resetRefusal(response, await readProblem(response));
}

async function resetPassword(reset: PasswordReset): Promise<PasswordResetResult> {
  // Without a form token nothing is sent, so only a failure after this leaves the result unknown.
  await csrfToken();
  const response = await postReset('/confirm', reset, saysWhenToRetry).catch(() => null);
  if (response?.status === 204) {
    sessionReplaced();
    return { outcome: 'changed' };
  }
  const problem = response && (await readProblem(response));
  const serverAnswered = response && (response.status < 500 || saysWhenToRetry(response) || isEmailOff(problem));
  if (!serverAnswered) {
    sessionReplaced();
    return { outcome: 'answer-lost' };
  }
  if (problem?.type === '/problems/code-not-accepted') return { outcome: 'wrong-code' };
  return refusedNewPassword(problem) ?? resetRefusal(response, problem);
}

/** The 503 of a waking database always does, and it comes before the new password is saved. */
function saysWhenToRetry({ status, headers }: Response) {
  return status === 503 && headers.has('Retry-After');
}

function resetRefusal(response: Response, problem: Problem | null): ResetRefusal {
  if (isEmailOff(problem)) return { outcome: 'email-off' };
  if (response.status === 429) {
    const limit = codeLimit(response, problem);
    if (limit) return { outcome: 'no-more-codes', retryDeadline: limit.retryDeadline };
    const retryDeadline = readRetryDeadline(response.headers.get('Retry-After'));
    return networkLimit(problem, retryDeadline) ?? { outcome: 'busy', retryDeadline };
  }
  // A guest's stale form token gets a 403, which `sameOriginWrite` turns into a 401 when nobody is signed in.
  return { outcome: [401, 403].includes(response.status) ? 'session-changed' : 'unconfirmed' };
}

function passwordRequestRefusal(response: Response, problem: Problem | null): PasswordRequestRefusal {
  if (response.status === 429) {
    return { outcome: 'rate-limited', retryDeadline: readRetryDeadline(response.headers.get('Retry-After')) };
  }
  if (problem?.type === '/problems/wrong-password') return { outcome: 'wrong-password' };
  return sessionRefusal(response);
}

function sessionRefusal(response: Response): SessionRefusal {
  if (isOutdatedPageRefusal(response)) return { outcome: 'outdated-page' };
  // Every server that has these routes answers them, so a missing one is an older release during a deploy or a rollback.
  if (response.status === 404) {
    reportOutdatedPage();
    return { outcome: 'outdated-page' };
  }
  if (response.status === 401) return { outcome: 'signed-out' };
  return { outcome: response.status === 403 ? 'session-changed' : 'unconfirmed' };
}

async function readRecoveryEmail(response: Response): Promise<RecoveryEmail> {
  const email = (await response.json()) as Partial<RecoveryEmail> | null;
  if (typeof email?.available !== 'boolean' || email.verified === undefined || email.waiting === undefined) {
    throw new TypeError('Invalid recovery email response');
  }
  return { available: email.available, verified: email.verified, waiting: email.waiting };
}

function postEmailForm(action: string, values?: Record<string, string>): Promise<Response> {
  return sameOriginWrite(`${RECOVERY_EMAIL_PATH}${action}`, {
    method: 'POST',
    headers: FORM,
    body: new URLSearchParams(values),
  });
}

const PAUSE_BETWEEN_CODES_MS = 60_000;

/** The server answers `too-many-codes` both for its pause between two codes and for a learner's daily limit. */
function codeLimit(response: Response, problem: Problem | null): CodeLimit | null {
  const isWholeAppLimit = problem?.type === '/problems/email-limit-reached';
  if (!isWholeAppLimit && problem?.type !== '/problems/too-many-codes') return null;
  const retryDeadline = readRetryDeadline(response.headers.get('Retry-After')) ?? deadlineAfter(PAUSE_BETWEEN_CODES_MS);
  const isPause = !isWholeAppLimit && retryDeadline.wall - Date.now() <= PAUSE_BETWEEN_CODES_MS;
  return { outcome: isPause ? 'code-pause' : 'no-more-codes', retryDeadline };
}

function isEmailOff(problem: Problem | null) {
  return problem?.type === '/problems/email-unavailable';
}

async function proposeRecoveryEmail(address: string, password?: string): Promise<EmailProposalResult> {
  const response = await postEmailForm('', { email: address, ...(password !== undefined && { password }) });
  if (response.status === 202) return { outcome: 'sent' };
  const problem = await readProblem(response);
  if (isEmailOff(problem)) return { outcome: 'email-off' };
  if (problem?.type === '/problems/password-required') return { outcome: 'password-required' };
  if (response.status === 400 && !problem?.type) {
    return { outcome: 'address-refused', reason: problem?.detail?.slice(0, 240) ?? 'Check the email address.' };
  }
  const retryDeadline = readRetryDeadline(response.headers.get('Retry-After'));
  return (
    networkLimit(problem, retryDeadline) ?? codeLimit(response, problem) ?? passwordRequestRefusal(response, problem)
  );
}

async function resendEmailCode(): Promise<CodeResendResult> {
  const response = await postEmailForm('/resend');
  if (response.status === 202) return { outcome: 'sent' };
  const problem = await readProblem(response);
  if (isEmailOff(problem)) return { outcome: 'email-off' };
  if (problem?.type === '/problems/code-ended') return { outcome: 'code-ended' };
  const retryDeadline = readRetryDeadline(response.headers.get('Retry-After'));
  return networkLimit(problem, retryDeadline) ?? codeLimit(response, problem) ?? sessionRefusal(response);
}

async function confirmRecoveryEmail(code: string): Promise<EmailConfirmResult> {
  const confirm = () => postEmailForm('/confirm', { code });
  const response = await readRetryingUnavailable(confirm, undefined, isDatabaseWaking);
  if (response.ok) return { outcome: 'confirmed', email: await readRecoveryEmail(response) };
  const problem = await readProblem(response);
  if (isEmailOff(problem)) return { outcome: 'email-off' };
  switch (problem?.type) {
    case '/problems/code-not-accepted':
      return { outcome: 'wrong-code' };
    case '/problems/code-ended':
      return { outcome: 'code-ended' };
    case '/problems/email-in-use':
      return { outcome: 'email-in-use' };
    default:
      return sessionRefusal(response);
  }
}

/** Email turned off is a 503 too, but only that one names its problem. */
async function isDatabaseWaking(response: Response): Promise<boolean> {
  return response.status === 503 && !(await readProblem(response.clone()))?.type;
}

async function cancelRecoveryEmail(): Promise<EmailCancelResult> {
  const response = await postEmailForm('/cancel');
  return response.status === 204 ? { outcome: 'canceled' } : sessionRefusal(response);
}

async function removeRecoveryEmail(password: string): Promise<EmailRemovalResult> {
  const response = await postEmailForm('/removal', { password });
  if (response.status === 204) return { outcome: 'removed' };
  return passwordRequestRefusal(response, await readProblem(response));
}

async function cancelDeletion(): Promise<DeletionCancelResult> {
  const response = await postForm(`${DELETION_RECOVERY_PATH}/cancel`);
  if (response.status === 403) {
    forgetCsrfToken();
    return { outcome: 'recovery-ended' };
  }
  if (response.status === 409) return { outcome: 'deadline-passed' };
  if (!response.ok) return { outcome: 'unconfirmed' };
  if (response.status === 204) {
    sessionReplaced();
    return { outcome: 'suspended' };
  }
  // Announced only after a complete answer, because the page treats a session change as another tab's and stops a retry.
  const profile = await readProfile(response);
  sessionReplaced();
  return { outcome: 'kept', ...profile };
}

/** A lost connection leaves the result unknown, because the server may have finished the request. */
async function orUnconfirmed<Result>(request: Promise<Result>): Promise<Result | { outcome: 'unconfirmed' }> {
  try {
    return await request;
  } catch {
    forgetCsrfToken();
    return { outcome: 'unconfirmed' };
  }
}

async function postForProfile(path: string, values: Record<string, string>): Promise<AccountProfile> {
  const response = await post(path, values);
  try {
    return await readProfile(response);
  } catch {
    throw new RequestUnconfirmedError(REQUEST_UNCONFIRMED);
  }
}

async function readProfile(response: Response): Promise<AccountProfile> {
  const profile = (await response.json()) as Partial<AccountProfile> | null;
  if (typeof profile?.username !== 'string' || !profile.username) throw new Error('Invalid account profile');
  return { username: profile.username };
}

let passwordChange: Promise<unknown> | null = null;

/** A change replaces this browser's session, so a check that left just before it can get a 401 while signed in. */
async function readCurrentProfile(signal?: AbortSignal): Promise<AccountProfile | null> {
  const response = await readRetryingUnavailable(() => sameOriginRequest(ACCOUNT_PROFILE_PATH, { signal }), signal);
  if (response.status === 401) {
    if (!passwordChange) return null;
    await passwordChange;
    return readCurrentProfile(signal);
  }
  if (!response.ok) throw new Error(ACCOUNT_LOAD_FAILED);
  const profile = (await response.json()) as Partial<AccountProfile> | null;
  if (typeof profile?.username !== 'string') throw new Error(ACCOUNT_LOAD_FAILED);
  return { username: profile.username };
}

export const httpAccount: AccountGateway = {
  prepareWrite: prepareCsrfToken,
  async signedIn(signal) {
    const response = await readRetryingUnavailable(() => sameOriginPublicRead(PUBLIC_SESSION_PATH, { signal }), signal);
    if (!response.ok) throw new Error(SESSION_CHECK_FAILED);
    const status = (await response.json()) as { signedIn?: unknown } | null;
    if (typeof status?.signedIn !== 'boolean') throw new Error(SESSION_CHECK_FAILED);
    return status.signedIn;
  },
  current: readCurrentProfile,
  async studySettings(signal) {
    return readStudySettings(await sameOriginRequest(STUDY_SETTINGS_PATH, { signal }));
  },
  async saveStudySettings(settings) {
    return readStudySettings(
      await sameOriginWrite(STUDY_SETTINGS_PATH, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      }),
    );
  },
  async verifyInvite(code, signal) {
    let response: Response;
    try {
      response = await postForm(INVITE_PATH, { code }, signal, inviteCsrfToken(signal));
    } catch {
      throw new Error('Couldn’t check the invite code. Check your connection and try again.');
    }
    if (response.status === 204) return;
    if (response.status === 400) {
      throw new InviteCodeError('That invite code didn’t match. Check it and try again.');
    }
    if (response.status === 403) forgetCsrfToken();
    if (response.status === 429) {
      throw new Error('Too many invite attempts. Wait a minute and try again.');
    }
    if (response.status === 503) {
      const problem = (await response.json().catch(() => null)) as { type?: string } | null;
      if (problem?.type === '/problems/signup-closed') {
        throw new Error('Account creation is closed right now.');
      }
      throw new Error('Couldn’t check the invite code right now. Try again in a moment.');
    }
    throw new Error('Couldn’t check the invite code. Please try again.');
  },
  async hasSignupGrant(signal) {
    const response = await sameOriginRequest(INVITE_PATH, { signal });
    if (response.status === 204) return true;
    if (response.status === 403) return false;
    throw new Error('Couldn’t check your invitation. Please try again.');
  },
  async signupPaused(signal) {
    const response = await sameOriginRequest(SIGNUP_STATUS_PATH, { signal });
    if (!response.ok) throw new Error('Signup status request failed');
    return ((await response.json()) as { paused?: unknown } | null)?.paused === true;
  },
  async signupCheckKey(askAgain) {
    if (askAgain) forgetCsrfToken();
    try {
      return (await csrfToken()).signupCheckKey ?? null;
    } catch {
      forgetCsrfToken();
      throw new Error(REQUEST_UNCONFIRMED);
    }
  },
  startSignupCheck: startTurnstile,
  async register({ username, password, signupCheckToken }: Signup) {
    const token: Record<string, string> = signupCheckToken === undefined ? {} : { signupCheckToken };
    return postForProfile(REGISTER_PATH, {
      username,
      password,
      ...signupConsentVersions,
      ...signupSource(),
      ...token,
    });
  },
  async signIn(username, password) {
    return postForProfile(SIGN_IN_PATH, { username, password });
  },
  async signOut() {
    await post(SIGN_OUT_PATH);
  },
  changePassword(passwords) {
    const change = orUnconfirmed(changePassword(passwords)).finally(() => {
      passwordChange = null;
    });
    passwordChange = change;
    return change;
  },
  requestResetCode: (name) => orUnconfirmed(requestResetCode(name)),
  resetPassword: (reset) => orUnconfirmed(resetPassword(reset)),
  async recoveryEmail(signal) {
    const response = await readRetryingUnavailable(() => sameOriginRequest(RECOVERY_EMAIL_PATH, { signal }), signal);
    if (!response.ok) throw new Error('Recovery email request failed');
    return readRecoveryEmail(response);
  },
  proposeRecoveryEmail: (address, password) => orUnconfirmed(proposeRecoveryEmail(address, password)),
  resendEmailCode: () => orUnconfirmed(resendEmailCode()),
  confirmRecoveryEmail: (code) => orUnconfirmed(confirmRecoveryEmail(code)),
  cancelRecoveryEmail: () => orUnconfirmed(cancelRecoveryEmail()),
  removeRecoveryEmail: (password) => orUnconfirmed(removeRecoveryEmail(password)),
  requestDeletion: (password) => orUnconfirmed(requestDeletion(password)),
  async deletionDeadline(signal) {
    const response = await sameOriginRequest(DELETION_RECOVERY_PATH, { signal });
    // An older server answers 401, because it has no such public route.
    if (response.status === 401 || response.status === 403) return null;
    if (response.status === 409) return 'passed';
    if (!response.ok) throw new Error('Deletion deadline request failed');
    return { purgeAfter: await readPurgeAfter(response) };
  },
  cancelDeletion: () => orUnconfirmed(cancelDeletion()),
};
