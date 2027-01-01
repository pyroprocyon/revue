import { sameOriginWrite } from '../../../shared/http/sameOriginRequest';
import { TooManyReports, type ReportReason } from '../application/sharedDeck';

/** A signed-in student is counted by account, so changing networks doesn't count them twice. */
export async function reportDeck(code: string, reason: ReportReason, signedIn: boolean): Promise<void> {
  const area = signedIn ? 'deck-links' : 'shared-decks';
  const response = await sameOriginWrite(`/api/v1/${area}/${encodeURIComponent(code)}/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  if (signedIn && response.status === 401) return reportDeck(code, reason, false);
  // The link is already off, which is what the report was for.
  if (response.status === 404) return;
  if (response.status === 429) throw new TooManyReports();
  if (!response.ok) throw new Error(`The report was answered with ${response.status}`);
}
