import { vi } from 'vitest';
import { jsonResponse } from './renderApp';

export const EMAIL = '/api/v1/me/email';

export type Email = { available: boolean; verified: string | null; waiting: string | null };
export type Answer = (email: Email, values: URLSearchParams) => Response | Promise<Response>;
export type Action = 'read' | 'propose' | 'resend' | 'confirm' | 'cancel' | 'removal' | 'changePassword' | 'register';

const ACTIONS: Record<string, Action> = {
  [EMAIL]: 'propose',
  [`${EMAIL}/resend`]: 'resend',
  [`${EMAIL}/confirm`]: 'confirm',
  [`${EMAIL}/cancel`]: 'cancel',
  [`${EMAIL}/removal`]: 'removal',
  '/api/v1/me/password': 'changePassword',
  '/api/v1/auth/register': 'register',
};

export const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
export const refuse = (status: number, type?: string, detail = 'Refused.'): Answer => {
  return () => jsonResponse(status, { type, detail });
};
export const limit = (type: string | undefined, seconds: number): Answer => {
  return () =>
    new Response(JSON.stringify({ type, detail: 'Refused.' }), {
      status: 429,
      headers: { 'Retry-After': String(seconds) },
    });
};

/** A server that keeps the account's addresses. `answers` replaces its usual answer to an action. */
export function serve(start: Partial<Email> = {}, answers: Partial<Record<Action, Answer>> = {}) {
  const email: Email = { available: true, verified: null, waiting: null, ...start };
  const session = { signedIn: true };
  const usual: Record<Action, Answer> = {
    read: () => jsonResponse(200, email),
    propose: (_, values) => {
      email.waiting = values.get('email');
      return jsonResponse(202);
    },
    resend: () => jsonResponse(202),
    confirm: () => {
      Object.assign(email, { verified: email.waiting, waiting: null });
      return jsonResponse(200, email);
    },
    cancel: () => {
      email.waiting = null;
      return new Response(null, { status: 204 });
    },
    removal: () => {
      email.verified = null;
      return new Response(null, { status: 204 });
    },
    changePassword: () => {
      email.waiting = null;
      return new Response(null, { status: 204 });
    },
    register: () => {
      session.signedIn = true;
      return jsonResponse(200, { username: 'learner' });
    },
  };
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const action = init?.method === 'POST' ? ACTIONS[path] : path === EMAIL ? 'read' : undefined;
    if (action) return (answers[action] ?? usual[action])(email, new URLSearchParams(init?.body as URLSearchParams));
    switch (path.split('?')[0]) {
      case '/api/v1/auth/csrf':
        return jsonResponse(200, { token: 'token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
      case '/api/v1/auth/session':
        return jsonResponse(200, { signedIn: session.signedIn });
      case '/api/v1/me':
        return session.signedIn ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      case '/api/v1/auth/invite':
        return new Response(null, { status: 204 });
      case '/api/v1/me/study-settings':
        return jsonResponse(200, { dailyNewCardLimit: 10 });
      default:
        return jsonResponse(404);
    }
  });
  vi.stubGlobal('fetch', fetcher);
  const sent = (action: Action) =>
    fetcher.mock.calls
      .filter(([path, init]) => init?.method === 'POST' && ACTIONS[path] === action)
      .map(([, init]) => Object.fromEntries(new URLSearchParams(init?.body as URLSearchParams)));
  return { answers, email, sent, session };
}
