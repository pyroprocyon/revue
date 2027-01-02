export type Random = () => number;

export function seededRandom(seed: number): Random {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

export const between = (random: Random, from: number, to: number) => from + random() * (to - from);

export function shuffled<T>(random: Random, items: readonly T[]) {
  return items
    .map((item) => ({ item, order: random() }))
    .toSorted((one, other) => one.order - other.order)
    .map(({ item }) => item);
}
