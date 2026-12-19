import { textLink, textLinkTarget } from './buttonStyles';
import { NewTabNote } from './NewTabNote';
import { cardDetailLabel } from './CardDetailContent';

const WEB_ADDRESS = /(^|[\s([{<"'“‘«（:,–—])((?:https?:\/\/|www\.)\S+)/giu;
const HAS_SCHEME = /^https?:\/\//i;
const MENTIONS_AN_ADDRESS = /https?:\/\/|www\./i;
const CONTAINS_A_DOMAIN = /[\p{L}\p{N}][.．。｡]\p{L}{2,}/u;
const CONTAINS_A_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const MARKS_AFTER_AN_ADDRESS = new Set(['.', ',', ';', ':', '!', '?', '"', "'", '…', '。', '，', '、']);
const SEPARATORS_BEFORE_AN_ADDRESS = new Set([':', ',', ';', '-', '–', '—', '(', '[', '{', '<', '（', '«', '“', '‘']);
const OPENING_MARKS = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
  ['>', '<'],
  ['）', '（'],
  ['”', '“'],
  ['’', '‘'],
  ['»', '«'],
]);
const WHITESPACE = /^\s$/u;
const HOST_LABEL = /^[a-z0-9_-]+$/;
const TOP_LEVEL_DOMAIN = /^[a-z][a-z0-9-]+$/;

function count(text: string, character: string) {
  return text.split(character).length - 1;
}

function endsWithStrayMark(address: string) {
  const last = address.at(-1) ?? '';
  const opening = OPENING_MARKS.get(last);
  if (opening !== undefined) return count(address, last) > count(address, opening);
  return MARKS_AFTER_AN_ADDRESS.has(last);
}

function hasUnclosedMark(text: string) {
  const unclosedStraightQuote = count(text, '"') % 2 === 1;
  return (
    unclosedStraightQuote ||
    [...OPENING_MARKS].some(([closing, opening]) => count(text, opening) > count(text, closing))
  );
}

function endsWithSeparator(text: string) {
  const last = text.at(-1) ?? '';
  return WHITESPACE.test(last) || SEPARATORS_BEFORE_AN_ADDRESS.has(last);
}

function dropLastWhile(text: string, shouldDrop: (text: string) => boolean) {
  let kept = text;
  while (kept !== '' && shouldDrop(kept)) kept = kept.slice(0, -1);
  return kept;
}

function isDomainName(hostname: string) {
  const labels = hostname.split('.');
  return (
    labels.length > 1 && labels.every((label) => HOST_LABEL.test(label)) && TOP_LEVEL_DOMAIN.test(labels.at(-1) ?? '')
  );
}

function linkableHref(address: string) {
  const href = HAS_SCHEME.test(address) ? address : `https://${address}`;
  try {
    const { username, password, hostname } = new URL(href);
    return username === '' && password === '' && isDomainName(hostname) ? href : undefined;
  } catch {
    return undefined;
  }
}

function firstLinkableAddress(source: string) {
  for (const match of source.matchAll(WEB_ADDRESS)) {
    const boundary = match[1] ?? '';
    const written = match[2] ?? '';
    const address = dropLastWhile(written, endsWithStrayMark);
    const href = linkableHref(address);
    if (href !== undefined) return { start: match.index + boundary.length, written, address, href };
  }
  return undefined;
}

function linkName(textBefore: string) {
  const name = dropLastWhile(textBefore.trim(), endsWithSeparator);
  const looksLikeAnAddress = MENTIONS_AN_ADDRESS.test(name) || CONTAINS_A_DOMAIN.test(name);
  return CONTAINS_A_LETTER_OR_DIGIT.test(name) && !hasUnclosedMark(name) && !looksLikeAnAddress ? name : undefined;
}

/**
 * A card's source text, such as a teacher's "Grade 6 Araling Panlipunan book, page 45" or a name
 * followed by a web address. When the address ends the source, the link goes on the name, so a long
 * address never stretches the card. A name that looks like an address doesn't carry the link, because
 * a phishing source could name one site and link to another. The link opens a new tab, so the student
 * keeps their place.
 */
export function CardSourceText({ source, flush = false }: Readonly<{ source: string; flush?: boolean }>) {
  const found = firstLinkableAddress(source);
  if (found === undefined) return source;

  const before = source.slice(0, found.start);
  const after = source.slice(found.start + found.address.length);
  const addressEndsSource = source.slice(found.start + found.written.length).trim() === '';
  const name = linkName(before);
  const link = (text: string, insideText: boolean) => (
    <a
      href={found.href}
      target="_blank"
      rel="noreferrer"
      className={`${textLink} ${textLinkTarget} ${flush || insideText ? 'px-0!' : ''}`}
    >
      {text}
      <NewTabNote />
    </a>
  );
  if (addressEndsSource && name !== undefined) return link(name, false);
  return (
    <>
      {before}
      {link(found.address, before !== '' || after !== '')}
      {after}
    </>
  );
}

export function CardSource({ source, citation = false }: Readonly<{ source: string; citation?: boolean }>) {
  const value = <CardSourceText source={source} flush={citation} />;
  if (citation) {
    return (
      <section className="border-t border-line pt-3">
        <h3 className="text-label font-semibold text-muted">{cardDetailLabel.source}</h3>
        <p className="text-label text-muted">{value}</p>
      </section>
    );
  }
  return (
    <p className="mt-3 text-label text-muted">
      {cardDetailLabel.source}: {value}
    </p>
  );
}
