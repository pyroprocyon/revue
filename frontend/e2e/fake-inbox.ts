/** Takes Resend's place in browser tests and previews, so neither sends real email. Messages stay in memory. */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

type Email = { from: string; to: string; reply_to: string; subject: string; html: string; text: string };
type Message = Email & { id: string; receivedAt: string };

const PORT = 8025;
const KEPT_MESSAGES = 200;
const FIELDS = ['from', 'to', 'reply_to', 'subject', 'html', 'text'] as const;

const messagesByKey = new Map<string, Message>();

createServer((request, response) => {
  answer(request, response).catch((error: unknown) => sendJson(response, 500, { message: String(error) }));
}).listen(PORT);

async function answer(request: IncomingMessage, response: ServerResponse) {
  const route = `${request.method} ${request.url}`;
  if (route === 'POST /emails') await receive(request, response);
  else if (route === 'GET /messages') sendJson(response, 200, newestFirst());
  else if (route === 'GET /') sendPage(response);
  else sendJson(response, 404, { message: 'Not found' });
}

async function receive(request: IncomingMessage, response: ServerResponse) {
  const key = request.headers['idempotency-key'];
  if (!/^Bearer \S+$/.test(request.headers.authorization ?? '')) {
    sendJson(response, 401, { message: 'Missing API key' });
    return;
  }
  const email: unknown = JSON.parse(await bodyOf(request));
  if (typeof key !== 'string' || !isEmail(email)) {
    sendJson(response, 422, { message: `Needs an Idempotency-Key and ${FIELDS.join(', ')}` });
    return;
  }
  // Like Resend, a repeated key returns the first answer and adds no second message.
  const message = messagesByKey.get(key) ?? { ...email, id: randomUUID(), receivedAt: new Date().toISOString() };
  messagesByKey.set(key, message);
  const [oldestKey] = messagesByKey.keys();
  if (oldestKey && messagesByKey.size > KEPT_MESSAGES) messagesByKey.delete(oldestKey);
  sendJson(response, 200, { id: message.id });
}

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function isEmail(value: unknown): value is Email {
  return (
    typeof value === 'object' &&
    value !== null &&
    FIELDS.every((field) => typeof Reflect.get(value, field) === 'string')
  );
}

function newestFirst() {
  return [...messagesByKey.values()].reverse();
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function sendPage(response: ServerResponse) {
  const messages = newestFirst().map(
    ({ to, subject, html, receivedAt }) =>
      `<article><h2>${escapeHtml(subject)}</h2><p>To ${escapeHtml(to)} at ${receivedAt}</p>` +
      `<iframe sandbox title="Message" srcdoc="${escapeHtml(html)}"></iframe></article>`,
  );
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
    `<!doctype html><html lang="en"><head><title>Revue preview inbox</title>
<meta name="viewport" content="width=device-width"><style>body{font:16px/1.5 sans-serif;max-width:640px;margin:auto;
padding:16px}h2{font-size:18px;margin:32px 0 0}p{margin:0 0 8px}iframe{width:100%;height:320px;border:1px solid #aaa}
</style></head><body><h1>Preview inbox</h1><p>Reload to see new emails. Nothing here was really sent.</p>
${messages.join('\n') || '<p>No emails yet.</p>'}</body></html>`,
  );
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}
