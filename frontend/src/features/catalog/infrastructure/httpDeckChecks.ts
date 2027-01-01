import { sameOriginWrite } from '../../../shared/http/sameOriginRequest';
import type { CheckedDeck, DeckChecks } from '../application/deckCheck';

/** The secret goes in the body, because an address with it would reach server logs. */
export const httpDeckChecks: DeckChecks = {
  async read(secret) {
    const response = await post('/api/v1/deck-check', { secret });
    return response.status === 404 ? null : ((await response.json()) as CheckedDeck);
  },
  async decide(secret, version, on) {
    const response = await post('/api/v1/deck-check/decision', { secret, version, on });
    if (response.status === 409) return 'changed';
    return response.status === 404 ? null : ((await response.json()) as CheckedDeck);
  },
};

async function post(path: string, body: object) {
  const response = await sameOriginWrite(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok && response.status !== 404 && response.status !== 409) {
    throw new Error(`POST ${path} answered ${response.status}`);
  }
  return response;
}
