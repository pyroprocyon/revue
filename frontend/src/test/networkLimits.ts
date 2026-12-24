export const NETWORK_BUSY = '/problems/network-busy';
export const NETWORK_DAY_LIMIT = '/problems/network-day-limit';

/** Cloudflare's own refusal is a web page, not one of Revue's JSON problems. */
export function cloudflareRefusal(retryAfter = '10'): Response {
  const page = '<!DOCTYPE html><title>Access denied | Error 1015</title><p>You are being rate limited</p>';
  return new Response(page, { status: 429, headers: { 'Content-Type': 'text/html', 'Retry-After': retryAfter } });
}

function textWithout(hidden: string, element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const part of copy.querySelectorAll(hidden)) part.remove();
  return copy.textContent;
}

export const seenText = (element: Element) => textWithout('.sr-only', element);
export const spokenText = (element: Element) => textWithout('[aria-hidden="true"]', element);
