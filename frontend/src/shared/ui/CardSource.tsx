import { textLink, textLinkTarget } from './buttonStyles';
import { cardDetailLabel } from './CardDetailContent';

const WEB_ADDRESS = /\b(?:https?:\/\/|www\.)\S+/i;
const HAS_SCHEME = /^https?:\/\//i;
const MARKS_AFTER_AN_ADDRESS = new Set(['.', ',', ';', ':', '!', '?', '"', "'", '”', '’', '»', '…', '）', '。']);
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
const LOOKS_LIKE_A_DOMAIN = /\.\p{L}/u;

function count(text: string, character: string) {
  return text.split(character).length - 1;
}

function endsWithStrayMark(address: string) {
  const last = address.at(-1) ?? '';
  if (last === ')') return count(address, ')') > count(address, '(');
  if (last === ']') return count(address, ']') > count(address, '[');
  return MARKS_AFTER_AN_ADDRESS.has(last);
}

function endsWithoutLetterOrDigit(text: string) {
  return !LETTER_OR_DIGIT.test(text.at(-1) ?? '');
}

function dropLastWhile(text: string, shouldDrop: (text: string) => boolean) {
  let kept = text;
  while (kept !== '' && shouldDrop(kept)) kept = kept.slice(0, -1);
  return kept;
}

function linkableHref(address: string) {
  const href = HAS_SCHEME.test(address) ? address : `https://${address}`;
  try {
    const { username, password, hostname } = new URL(href);
    return username === '' && password === '' && hostname.includes('.') ? href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A card's source text, such as a teacher's "Grade 6 Araling Panlipunan book, page 45" or a name
 * followed by a web address. When the address ends the source, the link goes on the name, so a long
 * address never stretches the card. A name that looks like an address never carries the link, so a
 * link never shows one address while opening another. The link opens a new tab, so the student keeps
 * their place.
 */
export function CardSourceText({ source, flush = false }: Readonly<{ source: string; flush?: boolean }>) {
  const match = WEB_ADDRESS.exec(source);
  if (match === null) return source;
  const address = dropLastWhile(match[0], endsWithStrayMark);
  const href = linkableHref(address);
  if (href === undefined) return source;

  const before = source.slice(0, match.index);
  const after = source.slice(match.index + address.length);
  const name = dropLastWhile(before, endsWithoutLetterOrDigit);
  const addressEndsSource = source.slice(match.index + match[0].length).trim() === '';
  const link = (text: string, insideText: boolean) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${textLink} ${textLinkTarget} ${flush || insideText ? 'px-0!' : ''}`}
    >
      {text}
    </a>
  );
  if (addressEndsSource && name !== '' && !LOOKS_LIKE_A_DOMAIN.test(name)) return link(name, false);
  return (
    <>
      {before}
      {link(address, before !== '' || after !== '')}
      {after}
    </>
  );
}

export function CardSource({ source, citation = false }: Readonly<{ source: string; citation?: boolean }>) {
  const value = <CardSourceText source={source} flush={citation} />;
  if (citation) {
    return (
      <section className="border-t border-line pt-3">
        <h3 className="text-support font-semibold text-muted">{cardDetailLabel.source}</h3>
        <p className="text-support text-muted">{value}</p>
      </section>
    );
  }
  return (
    <p className="mt-3 text-support text-muted">
      {cardDetailLabel.source}: {value}
    </p>
  );
}
