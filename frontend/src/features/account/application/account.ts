import type { DailyNewCardLimit } from '../../../shared/product/studyRules';
import type { SignupCheckBox, SignupCheckWidget } from './signupCheck';

export type AccountProfile = { username: string };
export type Signup = { username: string; password: string; signupCheckToken?: string };
export type NewPassword = { currentPassword: string; newPassword: string };
export type PasswordReset = { name: string; code: string; newPassword: string };
export type StudySettings = { dailyNewCardLimit: DailyNewCardLimit };

export type AccountRetryDeadline = Readonly<{ elapsed: number; wall: number }>;

export class SignupInviteRequiredError extends Error {}

/** The request may have been carried out, because no clear answer came back. */
export class RequestUnconfirmedError extends Error {}

/** The server made no account, because Revue is full or the maintainer paused new accounts. */
export class SignupPausedError extends Error {}

export class InviteCodeError extends Error {}

/** The password was right, but the account is waiting to be deleted. This browser can now see or cancel the deletion. */
export class AccountDeletionPendingError extends Error {
  constructor(
    message: string | undefined,
    /** Missing from an older server's answer. */
    readonly username?: string,
  ) {
    super(message);
  }
}

/** Too many requests came from the learner's network. Another connection works at once, so the wait is optional. */
export type NetworkLimit = {
  outcome: 'network-busy' | 'network-day-limit';
  retryDeadline: AccountRetryDeadline | null;
  passwordResetHelps?: boolean;
};

export function isNetworkLimit(result: { outcome: string }): result is NetworkLimit {
  return result.outcome === 'network-busy' || result.outcome === 'network-day-limit';
}

export class AccountRateLimitedError extends Error {
  constructor(
    readonly retryDeadline: AccountRetryDeadline | null,
    readonly networkLimit: NetworkLimit | null = null,
  ) {
    super('Please wait a moment and try again.');
  }
}

/** Why a signed-in learner's request wasn't carried out. */
export type SessionRefusal = { outcome: 'signed-out' | 'session-changed' | 'outdated-page' | 'unconfirmed' };

/** Why a request that asks for the password wasn't carried out. */
export type PasswordRequestRefusal =
  | { outcome: 'rate-limited'; retryDeadline: AccountRetryDeadline | null }
  | { outcome: 'wrong-password' }
  | SessionRefusal;

export type PasswordChangeResult =
  { outcome: 'changed' } | { outcome: 'not-accepted'; reason: string } | PasswordRequestRefusal;

export type DeletionRequestResult = { outcome: 'scheduled'; purgeAfter: string } | PasswordRequestRefusal;

/** Whether Revue can send emails, the confirmed address, and the one still waiting for its code. */
export type RecoveryEmail = Readonly<{ available: boolean; verified: string | null; waiting: string | null }>;

/** The server sends one code a minute to an address, and only a few each day. */
export type CodeLimit = { outcome: 'code-pause' | 'no-more-codes'; retryDeadline: AccountRetryDeadline };

export type CodeNotSent = CodeLimit | { outcome: 'email-off' };

export type SendLimit = CodeLimit | NetworkLimit;

export type EmailProposalResult =
  | { outcome: 'sent' | 'password-required' }
  | { outcome: 'address-refused'; reason: string }
  | CodeNotSent
  | NetworkLimit
  | PasswordRequestRefusal;

export type CodeResendResult = { outcome: 'sent' | 'code-ended' } | CodeNotSent | NetworkLimit | SessionRefusal;

export type EmailConfirmResult =
  | { outcome: 'confirmed'; email: RecoveryEmail }
  | { outcome: 'wrong-code' | 'code-ended' | 'email-in-use' | 'email-off' }
  | SessionRefusal;

export type EmailCancelResult = { outcome: 'canceled' } | SessionRefusal;

export type EmailRemovalResult = { outcome: 'removed' } | PasswordRequestRefusal;

export type ResetRefusal =
  | { outcome: 'no-more-codes'; retryDeadline: AccountRetryDeadline }
  | { outcome: 'busy'; retryDeadline: AccountRetryDeadline | null }
  | NetworkLimit
  | { outcome: 'email-off' | 'session-changed' | 'unconfirmed' };

/** The server never says whether the account exists, or whether it sent a code. */
export type ResetCodeResult = { outcome: 'accepted' } | ResetRefusal;

export type PasswordResetResult =
  { outcome: 'changed' | 'wrong-code' | 'answer-lost' } | { outcome: 'not-accepted'; reason: string } | ResetRefusal;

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
  signupPaused: (signal?: AbortSignal) => Promise<boolean>;
  /** The public key of Cloudflare's check, or null while the check is off. Asking again gets the server's newest answer. */
  signupCheckKey: (askAgain: boolean) => Promise<string | null>;
  startSignupCheck: (key: string, box: SignupCheckBox) => SignupCheckWidget;
  register: (input: Signup) => Promise<AccountProfile>;
  signIn: (usernameOrEmail: string, password: string) => Promise<AccountProfile>;
  signOut: () => Promise<void>;
  changePassword: (passwords: NewPassword) => Promise<PasswordChangeResult>;
  requestResetCode: (usernameOrEmail: string) => Promise<ResetCodeResult>;
  resetPassword: (reset: PasswordReset) => Promise<PasswordResetResult>;
  recoveryEmail: (signal?: AbortSignal) => Promise<RecoveryEmail>;
  /**
   * Sends a code to a new address. A confirmed one stays until the new one is confirmed. The password can be left out
   * only in the first minutes after signup.
   */
  proposeRecoveryEmail: (address: string, password?: string) => Promise<EmailProposalResult>;
  /** Sends a new code to the waiting address, and the older one stops working. */
  resendEmailCode: () => Promise<CodeResendResult>;
  confirmRecoveryEmail: (code: string) => Promise<EmailConfirmResult>;
  /** Drops the waiting address and keeps the confirmed one. */
  cancelRecoveryEmail: () => Promise<EmailCancelResult>;
  removeRecoveryEmail: (password: string) => Promise<EmailRemovalResult>;
  requestDeletion: (password: string) => Promise<DeletionRequestResult>;
  /** The deadline this browser may see after a recovery sign-in, whether it passed, or null without a recovery. */
  deletionDeadline: (signal?: AbortSignal) => Promise<DeletionDeadline | null>;
  cancelDeletion: () => Promise<DeletionCancelResult>;
}
