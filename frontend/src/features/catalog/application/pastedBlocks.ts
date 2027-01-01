import type { PastedCard, PastedText } from './pastedCards';

const QUESTION_LABEL = /^\s*q:\s*/i;
const ANSWER_LABEL = /^\s*a:\s*/i;
/** AI chats also write "**Q:**", "Question 1:", "- Q1:" or, for Filipino notes, "Tanong:". */
const LIST_MARKER = /^(?:[-*•]|#{1,6}|\d{1,3}[.)])\s+/;
const CHAT_LABEL = /^(\*\*|__)?([a-z]+) ?(\d{0,3})(\*\*|__)? ?:/i;
const QUESTION_WORDS = new Set(['q', 'question', 'tanong']);
const ANSWER_WORDS = new Set(['a', 'answer', 'sagot']);
const CODE_FENCE = /^(?:`{3,}|~{3,}) ?[\w-]*$/;
const CLOSING_CODE_FENCE = /^\s*(?:`{3,}|~{3,})\s*$/;
/** A card's code can start on the line of its label, as in "A: ```js". */
const OPENS_CODE_EXAMPLE = /(?:^|\s)(?:`{3,}|~{3,})[\w-]*\s*$/;
/** AI chats draw a line around the cards, such as "---". */
const DIVIDER = /^[-*_][-*_\s]{2,}$/;
/** ChatGPT's own copy button turns the mark that opens its code block into this word above the first card. */
const CODE_BLOCK_NAME = /^(?:plain ?)?text$/i;

type Label = { listed: boolean; number: string; text: string };
type Block = { question: Label | null; lines: string[] };

/**
 * Reads cards written as blocks. Blank lines separate cards, and in each card the first line is the question and the
 * remaining lines are the answer. A card that starts with "Q:" keeps its question going until a line that starts with
 * "A:", and a new "Q:" line starts the next card even without a blank line.
 */
export function readPastedBlocks(text: string): PastedText {
  const blocks = blocksIn(withoutWrappingFences(text.split(/\r\n|\r|\n/)));
  const cards = blocks.map(cardFromBlock);
  if (!everyCardIsLabeled(blocks, cards)) return { cards, leftOut: [] };
  return {
    cards: cards.filter((_, index) => !isLineOnItsOwn(blocks[index])),
    leftOut: blocks
      .filter((block, index) => isLineOnItsOwn(block) && !isCodeBlockName(blocks, cards, index))
      .map(({ lines }) => lines[0].trim())
      .filter((line) => !DIVIDER.test(line)),
  };
}

/**
 * When every card has labels, a line on its own is what an AI chat said around them. When some cards are typed without
 * labels, it can be a question that still needs its answer, so it stays a card to fix.
 */
function everyCardIsLabeled(blocks: Block[], cards: PastedCard[]) {
  const labeled = blocks.some(({ question }, index) => question !== null && cards[index].answer !== '');
  return labeled && blocks.every((block) => block.question !== null || isLineOnItsOwn(block));
}

/** Under a question that still needs its answer, the word may be that answer. */
function isCodeBlockName(blocks: Block[], cards: PastedCard[], index: number) {
  const followsUnansweredQuestion = index > 0 && cards[index - 1].answer === '';
  const opensCards = Boolean(blocks[index + 1]?.question);
  return CODE_BLOCK_NAME.test(blocks[index].lines[0].trim()) && opensCards && !followsUnansweredQuestion;
}

function isLineOnItsOwn({ question, lines }: Block) {
  return question === null && lines.length === 1;
}

/**
 * A learner who asks their AI chat for more cards often pastes the next set right after the last answer. A blank line
 * goes between them, so the set's first line doesn't join that answer. Other added text stays as it is.
 */
export function withPastedSetApart(before: string, after: string) {
  if (before.trim() === '' || !after.startsWith(before)) return after;
  const added = after.slice(before.length);
  const gap = before.slice(before.trimEnd().length) + added.slice(0, added.length - added.trimStart().length);
  const hasBlankLine = gap.split('\n').length > 2;
  return !hasBlankLine && startsCardSet(added.split('\n')) ? `${before}\n\n${added}` : after;
}

function startsCardSet(lines: string[]) {
  const firstLine = nextFilledLine(lines, -1);
  const opening = (lines[firstLine] ?? '').trim();
  const opensCodeBlock = CODE_FENCE.test(opening) || CODE_BLOCK_NAME.test(opening);
  const firstCard = opensCodeBlock ? nextFilledLine(lines, firstLine) : firstLine;
  const question = questionAt(lines, firstCard);
  return question !== null && hasAnswer(lines, firstCard, question);
}

/** A field that holds a label must be written back in a form that keeps it. */
export function startsWithLabel(line: string) {
  return readLabel(line, QUESTION_WORDS) !== null || readLabel(line, ANSWER_WORDS) !== null;
}

/**
 * Drops the code block marks an AI chat puts around the cards. A mark right under other lines stays unless a card starts
 * after it, because the card above may be about code.
 */
function withoutWrappingFences(lines: string[]) {
  let wrapped = false;
  let insideCodeExample = false;
  let insideLabeledCard = false;
  return lines.map((line, index) => {
    if (line.trim() === '') insideLabeledCard = false;
    else if (questionAt(lines, index)) {
      insideLabeledCard = true;
      insideCodeExample = false;
    }
    const closesFence = CLOSING_CODE_FENCE.test(line);
    if (!wrapped && !(closesFence && insideCodeExample)) {
      wrapped = CODE_FENCE.test(line.trim()) && !insideLabeledCard && opensWrapper(lines, index);
      insideCodeExample = !wrapped && line.trim() !== '' && (insideCodeExample || OPENS_CODE_EXAMPLE.test(line));
      return wrapped ? '' : line;
    }
    if (closesFence && !insideCodeExample) {
      wrapped = false;
      insideLabeledCard = false;
      return '';
    }
    if (closesFence) insideCodeExample = false;
    else if (OPENS_CODE_EXAMPLE.test(line)) insideCodeExample = true;
    return line;
  });
}

function opensWrapper(lines: string[], fence: number) {
  if (questionAt(lines, fence + 1)) return true;
  const underOtherLines = fence > 0 && lines[fence - 1].trim() !== '';
  return !underOtherLines && questionAt(lines, nextFilledLine(lines, fence)) !== null;
}

function blocksIn(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  lines.forEach((line, index) => {
    if (line.trim() === '') {
      const firstBlankLine = index > 0 && lines[index - 1].trim() !== '';
      if (current && firstBlankLine && !answerFollows(current, lines, index)) current = null;
      return;
    }
    const question = questionAt(lines, index);
    if (question || !current) {
      current = { question, lines: [line] };
      blocks.push(current);
    } else {
      current.lines.push(line);
    }
  });
  return blocks;
}

/** Some chats leave a blank line between a question and its answer. */
function answerFollows({ question, lines: blockLines }: Block, lines: string[], blankLine: number) {
  if (!question || answerLineIn(blockLines, question) !== -1) return false;
  const next = nextFilledLine(lines, blankLine);
  return next < lines.length && answerLabel(lines[next], question) !== null;
}

function cardFromBlock({ question, lines }: Block): PastedCard {
  if (!question) return { question: lines[0].trim(), answer: withoutAnswerWord(lines.slice(1)).trim() };
  const answerLine = answerLineIn(lines, question);
  const [, ...questionLines] = lines.slice(0, answerLine === -1 ? 1 : answerLine);
  const [firstAnswerLine = '', ...answerLines] = answerLine === -1 ? lines.slice(1) : lines.slice(answerLine);
  const answerStart = answerLabel(firstAnswerLine, question)?.text ?? firstAnswerLine;
  return {
    question: [question.text, ...questionLines].join('\n').trim(),
    answer: [answerStart, ...answerLines].join('\n').trim(),
  };
}

/** Under a question without a label, a numbered or listed label may be the answer itself, such as "A1: retinol". */
function withoutAnswerWord([firstLine = '', ...lines]: string[]) {
  const label = readLabel(firstLine, ANSWER_WORDS);
  const isLabel = label !== null && !label.listed && label.number === '';
  return [isLabel ? label.text : firstLine, ...lines].join('\n');
}

/** "A:" is the exact form Revue asks for, so it wins over another label earlier in the card. */
function answerLineIn(lines: string[], question: Label) {
  const exact = lines.findIndex((line, index) => index > 0 && ANSWER_LABEL.test(line));
  if (exact !== -1) return exact;
  return lines.findIndex((line, index) => index > 0 && answerLabel(line, question) !== null);
}

/** "Q:" always starts a card. Any other form counts only with an answer in the same form, because it may be typed text. */
function questionAt(lines: string[], index: number): Label | null {
  const line = lines[index] ?? '';
  const label = readLabel(line, QUESTION_WORDS);
  if (!label || QUESTION_LABEL.test(line)) return label;
  return hasAnswer(lines, index, label) ? label : null;
}

function hasAnswer(lines: string[], questionLine: number, question: Label) {
  for (let index = questionLine + 1; index < lines.length; index += 1) {
    const afterBlank = lines[index].trim() === '';
    const line = afterBlank ? (lines[nextFilledLine(lines, index)] ?? '') : lines[index];
    if (answerLabel(line, question)) return true;
    if (afterBlank || readLabel(line, QUESTION_WORDS)) return false;
  }
  return false;
}

/** "A1:" or "- A:" may start a list inside an answer, so a number or a list marker must match the question's. */
function answerLabel(line: string, question: Label): Label | null {
  const label = readLabel(line, ANSWER_WORDS);
  if (!label) return null;
  const numberFits = label.number === '' || label.number === question.number;
  return numberFits && (!label.listed || question.listed) ? label : null;
}

function readLabel(line: string, words: ReadonlySet<string>): Label | null {
  const text = line.trimStart();
  const unlisted = text.replace(LIST_MARKER, '');
  const match = CHAT_LABEL.exec(unlisted);
  if (!match || !words.has(match[2].toLowerCase())) return null;
  const [label, bold, , number, closedBold] = match;
  if (closedBold && closedBold !== bold) return null;
  const rest = unlisted.slice(label.length).trim();
  return { listed: unlisted !== text, number, text: bold && !closedBold ? withoutBoldEnd(rest, bold) : rest };
}

/** The bold ends right after the label, as in "**Q:** text", or with the line, as in "**Q: text**". */
function withoutBoldEnd(text: string, bold: string) {
  if (text.startsWith(bold)) return text.slice(bold.length).trimStart();
  return text.endsWith(bold) ? text.slice(0, -bold.length).trimEnd() : text;
}

function nextFilledLine(lines: string[], index: number) {
  let next = index + 1;
  while (next < lines.length && lines[next].trim() === '') next += 1;
  return next;
}
