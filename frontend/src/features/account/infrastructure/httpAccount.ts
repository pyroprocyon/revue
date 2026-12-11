import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { ACCOUNT_PROFILE_PATH } from '../../../shared/http/collectionReadPaths';
import { PUBLIC_SESSION_PATH } from '../../../shared/http/publicReadPaths';
import { readRetryingUnavailable } from '../../../shared/http/readRetryingUnavailable';
import {
  AccountRateLimitedError,
  InviteCodeError,
  SignupInviteRequiredError,
  type AccountGateway,
  type AccountProfile,
  type AccountRetryDeadline,
  type Signup,
  type StudySettings,
} from '../application/account';
import { DAILY_NEW_CARD_LIMITS } from '../../../shared/product/studyRules';
import {
  csrfToken,
  forgetCsrfToken,
  inviteCsrfToken,
  prepareCsrfToken,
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
    headers: { [headerName]: token, 'Content-Type': 'application/x-www-form-urlencoded' },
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
      if (path === REGISTER_PATH) {
        const problem = (await response.json().catch(() => null)) as { type?: string } | null;
        if (problem?.type === '/problems/signup-invite-required') {
          throw new SignupInviteRequiredError('Verify an invite code to create an account.');
        }
      }
      throw new Error(REFUSED_AFTER_SIGN_IN_CHANGE[path] ?? 'Your sign-in changed in another tab. Try again.');
    }
    const detail = (await response.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(detail?.detail?.slice(0, 240) ?? 'Please wait a moment and try again.');
  }
  forgetCsrfToken();
  announceSessionChange();
  return response;
}

async function postForProfile(path: string, values: Record<string, string>): Promise<AccountProfile> {
  const response = await post(path, values);
  try {
    const profile = (await response.json()) as Partial<AccountProfile> | null;
    if (!profile || typeof profile.username !== 'string' || !profile.username) throw new Error(REQUEST_UNCONFIRMED);
    return { username: profile.username };
  } catch {
    throw new Error(REQUEST_UNCONFIRMED);
  }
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
  async current(signal) {
    const response = await readRetryingUnavailable(() => sameOriginRequest(ACCOUNT_PROFILE_PATH, { signal }), signal);
    if (response.status === 401) return null;
    if (!response.ok) throw new Error(ACCOUNT_LOAD_FAILED);
    const profile = (await response.json()) as Partial<AccountProfile> | null;
    if (typeof profile?.username !== 'string') throw new Error(ACCOUNT_LOAD_FAILED);
    return { username: profile.username };
  },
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
};
