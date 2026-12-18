const NON_BREAKING_SPACE = ' ';

/** Groups digits with commas, as in “1,350”. */
export function countText(count: number): string {
  return count.toLocaleString('en-US');
}

export function cardNoun(count: number): string {
  return count === 1 ? 'card' : 'cards';
}

export function cardCountLabel(count: number): string {
  return `${count}${NON_BREAKING_SPACE}${cardNoun(count)}`;
}
