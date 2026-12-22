import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { ACCOUNT_PROFILE_PATH } from '../../../shared/http/collectionReadPaths';
import { PUBLIC_SESSION_PATH } from '../../../shared/http/publicReadPaths';
import { readRetryingUnavailable } from '../../../shared/http/readRetryingUnavailable';
import {
  AccountDeletionPendingError,
  AccountRateLimitedError,
  InviteCodeError,
  SignupInviteRequiredError,
  type AccountGateway,
  type AccountProfile,
  type AccountRetryDeadline,
  type DeletionCancelResult,
  type DeletionRequestResult,
  type NewPassword,
  type PasswordChangeResult,
  type PasswordRequestRefusal,
  type Signup,
  type StudySettings,
} from '../application/account';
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

const SESSION_CHECK_FAILED = 'We could not check your session. Please try again.';
const ACCOUNT_LOAD_FAILED = 'We could not load your account. Please try again.';
const REQUEST_UNCONFIRMED = 'We could not confirm the request. Check your connection, then try signing in.';
const STUDY_SETTINGS_PATH = '/api/v1/me/study-settings';
const REGISTER_PATH = '/api/v1/auth/register';
const SIGN_IN_PATH = '/api/v1/auth/login';
const SIGN_OUT_PATH = '/api/v1/auth/logout';
const INVITE_PATH = '/api/v1/auth/invite';
const PASSWORD_PATH = '/api/v1/me/password';
const DELETION_REQUEST_PATH = '/api/v1/me/deletion';
const DELETION_RECOVERY_PATH = '/api/v1/auth/deletion';
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
const REFUSED_AFTER_SIGN_IN_CHANGE: Record<string, string> = {
  [REGISTER_PATH]: 'Your sign-in changed in another tab, so your account wasn’t created. Try again.',
  [SIGN_IN_PATH]: 'Your sign-in changed in another tab. Try signing in again.',
  [SIGN_OUT_PATH]: 'Your sign-in changed in another tab. Try signing out again.',
};

function readRetryDeadline(header: string | null): AccountRetryDeadline | null {
  if (!header) return null;
  const now = Date.now();
  const delayMs = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  if (Number.isNaN(delayMs) || delayMs <= 0) return null;
  return {
    elapsed: Math.min(performance.now() + delayMs, Number.MAX_SAFE_INTEGER),
    wall: Math.min(now + delayMs, Number.MAX_SAFE_INTEGER),
  };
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
    throw new Error(REQUEST_UNCONFIRMED);
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new AccountRateLimitedError(readRetryDeadline(response.headers.get('Retry-After')));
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
      throw new AccountDeletionPendingError(problem.detail);
    }
    throw new Error(problem?.detail?.slice(0, 240) ?? 'Please wait a moment and try again.');
  }
  sessionReplaced();
  return response;
}

function sessionReplaced() {
  forgetCsrfToken();
  announceSessionChange();
}

type Problem = { type?: string; detail?: string };

async function readProblem(response: Response): Promise<Problem | null> {
  return (await response.json().catch(() => null)) as Problem | null;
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
  if (problem?.type === '/problems/password-not-accepted') {
    return { outcome: 'not-accepted', reason: problem.detail?.slice(0, 240) ?? 'Choose a different password.' };
  }
  return passwordRequestRefusal(response, problem);
}

function passwordRequestRefusal(response: Response, problem: Problem | null): PasswordRequestRefusal {
  if (response.status === 429) {
    return { outcome: 'rate-limited', retryDeadline: readRetryDeadline(response.headers.get('Retry-After')) };
  }
  if (isOutdatedPageRefusal(response)) return { outcome: 'outdated-page' };
  // Every server that has these routes answers them, so a missing one is an older release during a deploy or a rollback.
  if (response.status === 404) {
    reportOutdatedPage();
    return { outcome: 'outdated-page' };
  }
  if (response.status === 401) return { outcome: 'signed-out' };
  if (response.status === 403) return { outcome: 'session-changed' };
  return { outcome: problem?.type === '/problems/wrong-password' ? 'wrong-password' : 'unconfirmed' };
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
    throw new Error(REQUEST_UNCONFIRMED);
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
  async register(input: Signup) {
    return postForProfile(REGISTER_PATH, input);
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
