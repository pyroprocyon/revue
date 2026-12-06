import type { DailyNewCardLimit } from '../../../shared/product/studyRules';

export type AccountProfile = { username: string };
export type Signup = { username: string; password: string };
export type StudySettings = { dailyNewCardLimit: DailyNewCardLimit };

export type AccountRetryDeadline = Readonly<{ elapsed: number; wall: number }>;

export class SignupInviteRequiredError extends Error {}

export class InviteCodeError extends Error {}

export class AccountRateLimitedError extends Error {
  constructor(readonly retryDeadline: AccountRetryDeadline | null) {
    super('Please wait a moment and try again.');
  }
}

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
}
