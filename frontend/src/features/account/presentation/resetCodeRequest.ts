import type { CodeLimit } from '../application/account';
import { codePause, PAUSE_AFTER_A_CODE_MS } from './useNextCode';

const RESET_CODE_REQUEST_KEY = 'revue.reset-code-request';

type ResetCodeRequest = { name: string; askedAt: number };

/** Kept for this tab, because the server answers the same whether or not it sent a code, so only the page can count. */
export function noteResetCodeRequest(name: string) {
  const request: ResetCodeRequest = { name, askedAt: Date.now() };
  try {
    sessionStorage.setItem(RESET_CODE_REQUEST_KEY, JSON.stringify(request));
  } catch {
    // Storage is optional; without it the page offers a new code at once, and the server still waits a minute.
  }
}

export function forgetResetCodeRequest() {
  try {
    sessionStorage.removeItem(RESET_CODE_REQUEST_KEY);
  } catch {
    // Storage that can't be read holds no request either.
  }
}

export function lastResetCodeRequest(): ResetCodeRequest | null {
  try {
    const request = JSON.parse(sessionStorage.getItem(RESET_CODE_REQUEST_KEY) ?? 'null') as ResetCodeRequest | null;
    return typeof request?.name === 'string' && typeof request.askedAt === 'number' ? request : null;
  } catch {
    return null;
  }
}

function resetCodeRequestFor(name: string) {
  const request = lastResetCodeRequest();
  return request?.name.toLowerCase() === name.toLowerCase() ? request : null;
}

export function askedForResetCode(name: string) {
  return resetCodeRequestFor(name) !== null;
}

/** What is left of the minute the server waits before it sends this name another code. */
export function resetCodePause(name: string): CodeLimit | null {
  const request = resetCodeRequestFor(name);
  if (!request) return null;
  const left = request.askedAt + PAUSE_AFTER_A_CODE_MS - Date.now();
  // A device clock that was set back since then would otherwise show a longer wait.
  return left > 0 && left <= PAUSE_AFTER_A_CODE_MS ? codePause(left) : null;
}
