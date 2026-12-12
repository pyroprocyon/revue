import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['./**/*.{ts,tsx,css}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const TOKEN_DEFINITION = /--spacing-target(-fixed)?:/;
const RAW_TARGET_SIZE = /(?<![\w-])(min-h-12|min-w-12|4[48]px)(?![\w-])/;

function rawTargetSizes(files: Record<string, string>): string[] {
  return Object.entries(files).flatMap(([file, source]) =>
    source
      .split('\n')
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => RAW_TARGET_SIZE.test(line) && !TOKEN_DEFINITION.test(line))
      .map(({ number }) => `${file}:${number}`),
  );
}

describe('tap target sizes', () => {
  it('come from the target tokens', () => {
    expect(rawTargetSizes(sources)).toEqual([]);
  });

  it('detects a raw 48 px or 44 px target and a minimum written as 12', () => {
    expect(
      rawTargetSizes({
        'a.css': '.close {\n  width: 48px;\n}',
        'b.tsx': '<a className="min-h-12 px-2" />',
        'c.tsx': '<button className="size-[44px]" />',
        'd.css': '@theme {\n  --spacing-target-fixed: 48px;\n}',
        'e.tsx': '<span className="size-12" />',
      }),
    ).toEqual(['a.css:2', 'b.tsx:1', 'c.tsx:1']);
  });
});
