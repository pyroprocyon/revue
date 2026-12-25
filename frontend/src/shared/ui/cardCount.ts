export const NON_BREAKING_SPACE = ' ';

/** `toLocaleString` took 5 ms of opening Today at 4x CPU, so only a count that needs a comma uses it. */
export function countText(count: number): string {
  return count < 1000 ? String(count) : count.toLocaleString('en-US');
}

export function cardNoun(count: number): string {
  return count === 1 ? 'card' : 'cards';
}

export function cardCountLabel(count: number): string {
  return `${count}${NON_BREAKING_SPACE}${cardNoun(count)}`;
}
