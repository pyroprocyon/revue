import { textLink, textLinkTarget } from './buttonStyles';
import { cardDetailLabel } from './CardDetailContent';

const WEB_ADDRESS = /\b(?:https?:\/\/|www\.)\S+/i;
const HAS_SCHEME = /^https?:\/\//i;
const SENTENCE_PUNCTUATION_AT_END = /[.,;:!?]$/;

/**
 * A card's source text, such as a teacher's "Grade 6 Araling Panlipunan book, page 45" or a name
 * followed by a web address. The address becomes a link on the name, so a long address never
 * stretches the card. The link opens a new tab, so the student keeps their place.
 */
export function CardSourceText({ source, flush = false }: Readonly<{ source: string; flush?: boolean }>) {
  const written = WEB_ADDRESS.exec(source)?.[0];
  if (written === undefined) return source;
  const address = written.replace(SENTENCE_PUNCTUATION_AT_END, '');
  const name = source.replace(written, '').trim().replace(/:$/, '');
  return (
    <a
      href={HAS_SCHEME.test(address) ? address : `https://${address}`}
      target="_blank"
      rel="noreferrer"
      className={`${textLink} ${textLinkTarget} ${flush ? 'px-0!' : ''}`}
    >
      {name || address}
    </a>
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
