import type { DailyNewCardLimit } from '../../../shared/product/studyRules';

export type AccountProfile = { username: string };
export type Signup = { username: string; password: string };
export type NewPassword = { currentPassword: string; newPassword: string };
export type StudySettings = { dailyNewCardLimit: DailyNewCardLimit };

export type AccountRetryDeadline = Readonly<{ elapsed: number; wall: number }>;

export class SignupInviteRequiredError extends Error {}

export class InviteCodeError extends Error {}

/** The password was right, but the account is waiting to be deleted. This browser can now see or cancel the deletion. */
export class AccountDeletionPendingError extends Error {}

export class AccountRateLimitedError extends Error {
  constructor(readonly retryDeadline: AccountRetryDeadline | null) {
    super('Please wait a moment and try again.');
  }
}

/** Why a request that asks for the password wasn't carried out. */
export type PasswordRequestRefusal =
  | { outcome: 'rate-limited'; retryDeadline: AccountRetryDeadline | null }
  | { outcome: 'wrong-password' | 'signed-out' | 'session-changed' | 'outdated-page' | 'unconfirmed' };

export type PasswordChangeResult =
  { outcome: 'changed' } | { outcome: 'not-accepted'; reason: string } | PasswordRequestRefusal;

export type DeletionRequestResult = { outcome: 'scheduled'; purgeAfter: string } | PasswordRequestRefusal;

export type DeletionDeadline = { purgeAfter: string } | 'passed';

export type DeletionCancelResult =
  | { outcome: 'kept'; username: string }
  | { outcome: 'suspended' | 'deadline-passed' | 'recovery-ended' | 'unconfirmed' };

export interface AccountGateway {
  prepareWrite: (this: void) => void;
  signedIn: (signal?: AbortSignal) => Promise<boolean>;
  current: (signal?: AbortSignal) => Promise<AccountProfile | null>;
  studySettings: (signal?: AbortSignal) => Promise<StudySettings>;
  saveStudySettings: (settings: StudySettings) => Promise<StudySettings>;
  verifyInvite: (code: string, signal?: AbortSignal) => Promise<void>;
  hasSignupGrant: (signal?: AbortSignal) => Promise<boolean>;
  register: (input: Signup) => Promise<AccountProfile>;
  signIn: (username: string, password: string) => Promise<AccountProfile>;
  signOut: () => Promise<void>;
  changePassword: (passwords: NewPassword) => Promise<PasswordChangeResult>;
  requestDeletion: (password: string) => Promise<DeletionRequestResult>;
  /** The deadline this browser may see after a recovery sign-in, whether it passed, or null without a recovery. */
  deletionDeadline: (signal?: AbortSignal) => Promise<DeletionDeadline | null>;
  cancelDeletion: () => Promise<DeletionCancelResult>;
}
