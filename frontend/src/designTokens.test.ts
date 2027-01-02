import { parseSync, Visitor } from 'rolldown/utils';
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['./**/*.{ts,tsx,css}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const GRID_PX = 4;
const NUDGES_PX = [1, 2];
const ICON_SIZES_PX = [16, 20, 24, 32, 48];
const LOWEST_SHARED_LAYER = 10;
const SWITCH_WIDTHS_REM = [12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 34, 40, 60, 64, 80];

const SPACING_PROPERTY = /^(?:(?:scroll-)?(?:padding|margin)|gap|row-gap|column-gap)/;
const SIZE_PROPERTY = /^(?:width|height|inline-size|block-size)$/;
const ICON_SIZE_VARIABLE = /^--.*icon-(?:size|width|height)$/;
const SPACING_CLASS = /^(?:(?:scroll-)?[pm][trblxyse]?|(?:gap|space)(?:-[xy])?)-(\d*\.?\d+|\[.+\])$/;
const SIZE_CLASS = /^(?:size|w|h)-(\d*\.?\d+|\[.+\])$/;
const TIME_CLASS = /^(?:duration|delay)-\[?-?[\d.]*[1-9]/;
const ANIMATION_CLASS = /^(?:animate|transition)-\[/;
const LAYER_CLASS = /^z-\[?(\d+)\]?$/;

const OFF_GRID = 'is off the 4 px grid';
const ODD_ICON = 'is not an icon size (16, 20, 24, 32 or 48 px)';
const ODD_STROKE = 'changes the icon stroke';
const RAW_TIME = 'is a time without a --duration name';
const RAW_FOCUS_RING = 'draws its own focus ring; use focus-ring or focus-ring-inset';
const RAW_LAYER = 'is a page layer without a --layer name';
const RAW_TEXT_SIZE = 'is a text size without a text role';
const RAW_CORNER = 'is a corner without a radius token';
const ODD_SWITCH = 'switches the layout at a width outside SWITCH_WIDTHS_REM';

const KEPT_VALUES: Record<string, string> = {
  'ExamFeelQuestion.tsx @min-[15rem]:grid-cols-2':
    'Two answers share a row from this width. At 200% text on a 320 px phone they broke letter by letter.',
  'PastePreview.tsx px-3.5': 'Keeps the inline editor text 8 px from the selection rail.',
  'SavedReviewerSettings.tsx gap-[min(0.625rem,10px)]': 'The settings row keeps 10 px until it is designed again.',
  'index.css px-[min(0.875rem,14px)]': 'Every text field has 14 px sides.',
  'index.css padding-inline: calc(min(0.875rem, 14px) + 1px) 3rem': 'Lines the exam date up with text field content.',
  'index.css margin-inline-end: calc(min(0.875rem, 14px) + 1px)': 'Lines the exam date icon up with the field side.',
  'buttonStyles.ts pt-[calc(0.375rem-1px)]': 'A segment fits a 48 px target with its label 1 px above center.',
  'buttonStyles.ts pb-[calc(0.375rem+1px)]': 'A segment fits a 48 px target with its label 1 px above center.',
  'review-result.css margin-inline-start: -15px':
    'Lines the first confetti piece up with the text, because that piece sits 15 px in.',
  'FlashCard.tsx size-7': 'A 28 px tile whose padding leaves a 16 px icon.',
  'FlashCard.tsx p-1.5': 'The padding that leaves a 16 px icon in its 28 px tile.',
  'HeaderLinks.tsx text-[1.5rem]': 'The logo keeps its own size.',
  'HeaderLinks.tsx lg:text-[2.1875rem]': 'The logo keeps its own size.',
  'index.css font-size: 2.1875rem': 'The logo keeps its own size.',
  'index.css font-size: min(var(--text-section), 0.5rem + 3.1vw)':
    'The exam list title stays on one line beside two buttons on a 320 px phone.',
  'index.css width: 2.5rem': 'The logo keeps its own size.',
  'index.css height: 2.5rem': 'The logo keeps its own size.',
  'study-page.css font-size: 1.25rem': 'Sizes a drawn plus and minus sign, not text.',
  'deck-cover.css font-size: clamp(1.75rem, 8.2vw, 2.25rem)':
    'A deck name of 50 characters fits the cover on a 320 px phone and still fills it on a wide one.',
  'flash-card.css font-size: var(--review-fitted-text-size, 1.25rem)': 'The answer shrinks to fit the study card.',
  'flash-card.css font-size: var(--review-fitted-text-size, 1rem)': 'The answer shrinks to fit the study card.',
  'TodayPath.tsx strokeWidth={3}': 'The check on a studied day must read at a glance.',
  'SelectionCheckbox.tsx strokeWidth={3.3}': 'The check in a checkbox must read at a glance.',
  'index.css --card-flip-edge-on: 132ms': 'The moment the turning card is edge-on, which follows from its curve.',
  'flash-card.css --card-flip-edge-on: 156ms':
    'The moment the study card is edge-on, which follows from its own curve.',
  'exam-aces.css @container (height < 1.25rem)':
    'Hides a full deck’s small heart when its name and count leave less than 20 px.',
  'story.css font-size: calc(var(--text-title) - 1px)':
    'Keeps “2 weeks later. Still know it?” on one line on a 375 px phone.',
  'climb.css font-size: 3.25rem': 'The count on Your climb is what the learner should read first, as approved.',
  'climb.css font-size: 2.5rem': 'The same count with four or five digits, or on a 320 px phone.',
  'climb.css font-size: 2.125rem': 'The same count with three digits or more on a narrow phone, beside the arrow.',
  'climb.css font-size: 1.875rem': 'The same count with four or five digits on a 320 px phone.',
  'climb.css font-size: 4.25rem': 'The same count beside the chart, as approved.',
  'climb.css font-size: 3.125rem': 'The same count with three digits, so its words fit beside it.',
  'climb.css font-size: 2.25rem': 'The same count with four or five digits, so its words fit beside it.',
  'climb.css width: 0.75rem':
    'The exam mark stands inside a line of small text, so its icon is smaller than the others.',
  'climb.css height: 0.75rem': 'The same exam mark.',
  'aces.css font-size: 3rem': 'The count leads each panel of Jinx and Remi, as approved.',
  'aces.css font-size: 2.25rem': 'The same count at 200% text on a phone, so four digits fit.',
  'day-card.css @container (height < 8rem)': 'A day card this small has no room for its name.',
  'flash-card.css transition: opacity 1ms linear var(--card-flip-edge-on)':
    'Swaps the card faces at once; only the delay is visible.',
  'landing.css transition: transform var(--duration-spring) var(--ease-bouncy), opacity 1ms linear var(--card-flip-edge-on)':
    'Swaps the sample card faces at once; only the delay is visible.',
};
/** Files whose job is to name colors. The Aces' gems and metals and the landing page's plates are apart, so only the screens that show them load them. */
const PALETTES = [
  './theme.css',
  './features/study/presentation/ace-finishes.css',
  './features/study/presentation/deck-metals.css',
  './features/study/presentation/card-back.css',
  './features/study/presentation/day-card-hours.css',
  './features/study/presentation/climb-colors.css',
  './features/study/presentation/milestone-colors.css',
  './features/study/presentation/moon-and-sun.css',
  './features/study/presentation/nice-work-colors.css',
  './features/study/presentation/fireworkInks.ts',
  './features/study/presentation/how-it-works/story-colors.css',
  './app/pages/landing-plates.css',
];
const OWN_TEXT_SIZES = ['./app/pages/landing.css', './app/pages/landing-side-by-side.css'];
/** Colors written outside theme.css, mostly in drawn backdrops, card edges and washes. These counts only go down. */
const OWN_COLORS: Record<string, number> = {
  './app/pages/landing.css': 6,
  './features/catalog/presentation/paste-cards.css': 1,
  './features/study/presentation/flash-card.css': 3,
  './features/study/presentation/review-result.css': 1,
  './features/study/presentation/study-page.css': 1,
  './index.css': 21,
  './shared/ui/appearance.ts': 2,
  './shared/ui/public-page.css': 10,
  './shared/ui/surface-finishes.css': 31,
  './shared/ui/toast-viewport.css': 1,
};
const RAW_COLOR =
  /(?<![/\w]|url\()#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|\b(?:rgba?|hsla?|hwb|color|oklch|oklab|lch|lab)\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi;

type Problem = { file: string; line: number; value: string; reason: string };
type Report = (value: string, reason: string) => void;

function lengthsPx(value: string) {
  return [...value.matchAll(/(?<![\w.-])-?(\d*\.?\d+)(rem|px)\b/g)].map(
    ([, amount, unit]) => Number(amount) * (unit === 'rem' ? 16 : 1),
  );
}

function onGrid(px: number) {
  return px % GRID_PX === 0 || NUDGES_PX.includes(px);
}

function isIconSize(size: string) {
  const growsWithText = /\dem\b/.test(size);
  return !growsWithText && utilityLengthsPx(size).every((px) => ICON_SIZES_PX.includes(px));
}

function switchesAtSharedWidth(query: string) {
  return [...query.matchAll(/(\d*\.?\d+)(r?em|px)\b/g)].every(
    ([, width, unit]) => unit === 'rem' && SWITCH_WIDTHS_REM.includes(Number(width)),
  );
}

function hasRawTime(value: string) {
  return [...value.matchAll(/(?<![\w.-])-?(\d*\.?\d+)m?s\b/g)].some(([, amount]) => Number(amount) > 0);
}

function utilityLengthsPx(amount: string) {
  return /^\d*\.?\d+$/.test(amount) ? [Number(amount) * GRID_PX] : lengthsPx(amount.replace(/^\[|\]$/g, ''));
}

function splitVariants(className: string) {
  const [variants = ''] = /^(?:(?:\[[^\]]*\]|\([^)]*\)|[^[\]():\s])+:)*/.exec(className) ?? [];
  return {
    variants,
    utility: className
      .slice(variants.length)
      .replace(/^[!-]+|!$/g, '')
      .replaceAll('_', ' '),
  };
}

function checkDeclaration(property: string, value: string, selectors: string[], report: Report) {
  const declaration = `${property}: ${value}`;
  if (SPACING_PROPERTY.test(property) && !lengthsPx(value).every(onGrid)) report(declaration, OFF_GRID);
  const stylesSvg = /\bsvg$/.test(selectors.at(-1) ?? '');
  const sizesIcon = (stylesSvg && SIZE_PROPERTY.test(property)) || ICON_SIZE_VARIABLE.test(property);
  if (sizesIcon && !isIconSize(value)) report(declaration, ODD_ICON);
  if (!property.startsWith('--duration-') && hasRawTime(value)) report(declaration, RAW_TIME);
  const focusRule = selectors.some((selector) => /focus/.test(selector) && !selector.startsWith('@utility focus-ring'));
  if (focusRule && property.startsWith('outline') && value !== 'none') report(declaration, RAW_FOCUS_RING);
  if (property === 'z-index' && Number.parseInt(value, 10) >= LOWEST_SHARED_LAYER) report(declaration, RAW_LAYER);
  if (property === 'font-size' && lengthsPx(value).length > 0) report(declaration, RAW_TEXT_SIZE);
}

function checkClass(className: string, report: Report) {
  const { variants, utility } = splitVariants(className);
  const reportClass: Report = (_, reason) => report(className, reason);
  const switches = variants.match(/(?<=^|:)@[^:]+/g) ?? [];
  if (!switches.every((name) => /^@(?:m(?:in|ax)-)?\[/.test(name) && switchesAtSharedWidth(name)))
    report(className, ODD_SWITCH);
  const [, property, value] = /^\[([\w-]+):(.+)\]$/.exec(utility) ?? [];
  if (property && value) return checkDeclaration(property, value, [variants], reportClass);

  const [, spacing] = SPACING_CLASS.exec(utility) ?? [];
  if (spacing && !utilityLengthsPx(spacing).every(onGrid)) report(className, OFF_GRID);
  if (/svg\]?:$/.test(variants)) checkIconSize(className, report);
  const animationTime = ANIMATION_CLASS.test(utility) && hasRawTime(utility);
  if (TIME_CLASS.test(utility) || animationTime) report(className, RAW_TIME);
  if (variants.includes('focus') && /^outline(?:-|$)/.test(utility) && utility !== 'outline-none')
    report(className, RAW_FOCUS_RING);
  const [, layer] = LAYER_CLASS.exec(utility) ?? [];
  if (Number(layer) >= LOWEST_SHARED_LAYER) report(className, RAW_LAYER);
  if (/^text-\[/.test(utility) && lengthsPx(utility.slice('text-['.length)).length > 0)
    report(className, RAW_TEXT_SIZE);
  if (/^rounded(?:-[a-z]+)*-\[/.test(utility)) report(className, RAW_CORNER);
}

function checkIconSize(className: string, report: Report) {
  const [, size] = SIZE_CLASS.exec(splitVariants(className).utility) ?? [];
  if (size && !isIconSize(size)) report(className, ODD_ICON);
}

function classNames(text: string) {
  return text.split(/[\s"'`;{}]+/).filter(Boolean);
}

function rawColors(source: string) {
  return source.replace(/\/\*[^]*?\*\//g, '').match(RAW_COLOR) ?? [];
}

function cssProblems(file: string, source: string) {
  const problems: Problem[] = [];
  const css = source.replace(/\/\*[^]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const selectors: string[] = [];
  for (const { 1: raw = '', 2: end, index } of css.matchAll(/([^{};]*)([{};])/g)) {
    const text = raw.trim().replace(/\s+/g, ' ');
    const line = css.slice(0, index + raw.length - raw.trimStart().length).split('\n').length;
    const report: Report = (value, reason) => problems.push({ file, line, value, reason });
    if (end === '{') {
      selectors.push(text);
      if (text.startsWith('@container') && !switchesAtSharedWidth(text)) report(text, ODD_SWITCH);
    } else if (text.startsWith('@apply ')) for (const name of classNames(text.slice(7))) checkClass(name, report);
    else {
      const [, property, value] = /^([\w-]+): *(.+)$/.exec(text) ?? [];
      if (property && value) checkDeclaration(property, value, selectors, report);
    }
    if (end === '}') selectors.pop();
  }
  return OWN_TEXT_SIZES.includes(file) ? problems.filter(({ reason }) => reason !== RAW_TEXT_SIZE) : problems;
}

function scriptProblems(file: string, source: string) {
  const problems: Problem[] = [];
  const reportAt =
    (line: number): Report =>
    (value, reason) =>
      problems.push({ file, line, value, reason });
  source.split('\n').forEach((text, index) => {
    for (const name of classNames(text)) checkClass(name, reportAt(index + 1));
  });

  const parsed = parseSync(file, source);
  expect(parsed.errors, file).toEqual([]);
  const icons = new Set<string>();
  new Visitor({
    ImportDeclaration: (node) => {
      if (node.source.value === 'lucide-react') for (const { local } of node.specifiers) icons.add(local.name);
    },
    JSXOpeningElement: ({ name, attributes }) => {
      if (name.type !== 'JSXIdentifier' || !(icons.has(name.name) || name.name.endsWith('Icon'))) return;
      for (const attribute of attributes) {
        if (attribute.type !== 'JSXAttribute') continue;
        const text = source.slice(attribute.start, attribute.end);
        const report = reportAt(source.slice(0, attribute.start).split('\n').length);
        if (attribute.name.name === 'className') for (const part of classNames(text)) checkIconSize(part, report);
        if (attribute.name.name === 'strokeWidth') report(text, ODD_STROKE);
        const [, size] = /^size=\{([\d.]+)\}$/.exec(text) ?? [];
        if (size && !isIconSize(`${size}px`)) report(text, ODD_ICON);
      }
    },
  }).visit(parsed.program);
  return problems;
}

function problemsIn(files: Record<string, string>) {
  return Object.entries(files).flatMap(([file, source]) =>
    file.endsWith('.css') ? cssProblems(file, source) : scriptProblems(file, source),
  );
}

function keptKey({ file, value }: Problem) {
  return `${file.slice(file.lastIndexOf('/') + 1)} ${value}`;
}

function describeProblem({ file, line, value, reason }: Problem) {
  return `${file}:${line} ${value} ${reason}`;
}

describe('design tokens', () => {
  const problems = problemsIn(sources);

  it('set every space, icon, time, focus ring, layer, text size and layout switch', () => {
    expect(problems.filter((problem) => !(keptKey(problem) in KEPT_VALUES)).map(describeProblem)).toEqual([]);
  });

  it('name every new color in theme.css', () => {
    const counts = Object.entries(sources)
      .filter(([file]) => !PALETTES.includes(file))
      .map(([file, source]) => [file, rawColors(source).length] as const)
      .filter(([, count]) => count > 0);
    const advice = 'Name a new color in theme.css, and lower the count of a file that lost one';
    expect(Object.fromEntries(counts), advice).toEqual(OWN_COLORS);
  });

  it('list no kept value that is gone from the code', () => {
    const found = new Set(problems.map(keptKey));
    expect(Object.keys(KEPT_VALUES).filter((key) => !found.has(key))).toEqual([]);
  });

  it.each([
    [
      OFF_GRID,
      'p-1.5',
      'sm:gap-x-2.5',
      '-mt-3.5',
      'data-[state=open]:mb-[10px]',
      'px-[min(0.625rem,10px)]!',
      '[row-gap:6px]',
      'mt-[calc(var(--x)_+_10px)]',
    ],
    [
      RAW_TIME,
      'duration-150',
      'delay-[0.2s]',
      'delay-[-200ms]',
      'animate-[spin_300ms_linear]',
      '[transition-duration:120ms]',
    ],
    [RAW_FOCUS_RING, 'focus-visible:outline-2', 'focus-visible:outline-offset-4', 'focus:outline-accent'],
    [RAW_LAYER, 'z-10', 'max-sm:z-[50]'],
    [RAW_TEXT_SIZE, 'text-[14px]', 'lg:text-[1.2rem]', 'text-[calc(1rem_+_1px)]'],
    [RAW_CORNER, 'rounded-[10px]', 'rounded-t-[1rem]'],
    [ODD_ICON, '[&>svg]:size-3.5', '[&_svg]:w-[18px]'],
    [
      ODD_SWITCH,
      '@min-[19rem]:flex',
      '@max-[17rem]/workspace:px-1!',
      'sm:@min-[20em]:grid',
      '@[36rem]:grid',
      '@xl:grid',
      '@max-md:flex',
    ],
  ])('reject a class that %s', (reason, ...classes) => {
    const markup = `export const A = () => <p className="${classes.join(' ')}" />;`;
    expect(problemsIn({ './A.tsx': markup }).map(describeProblem)).toEqual(
      classes.map((name) => `./A.tsx:1 ${name} ${reason}`),
    );
    expect(problemsIn({ './a.css': `.a {\n  @apply ${classes.join(' ')};\n}` }).map(describeProblem)).toEqual(
      classes.map((name) => `./a.css:2 ${name} ${reason}`),
    );
  });

  it.each([
    [OFF_GRID, '.a { padding: 4px 0.625rem; }', 'padding: 4px 0.625rem'],
    [OFF_GRID, '.a { scroll-margin-top: -6px; }', 'scroll-margin-top: -6px'],
    [OFF_GRID, '.a { row-gap: 10px }', 'row-gap: 10px'],
    [RAW_TIME, '.a { transition: opacity .2s ease; }', 'transition: opacity .2s ease'],
    [RAW_TIME, '.a { --slide: 420ms var(--ease-bouncy); }', '--slide: 420ms var(--ease-bouncy)'],
    [RAW_FOCUS_RING, '.a:focus-visible { outline-offset: -3px; }', 'outline-offset: -3px'],
    [RAW_FOCUS_RING, '.a { @variant focus-visible { outline-color: red; } }', 'outline-color: red'],
    [RAW_LAYER, '.a { z-index: 40; }', 'z-index: 40'],
    [RAW_LAYER, '.a { z-index: 40 !important; }', 'z-index: 40 !important'],
    [RAW_TIME, '.a { animation-delay: -200ms; }', 'animation-delay: -200ms'],
    [RAW_TEXT_SIZE, '.a { font-size: 1.1rem; }', 'font-size: 1.1rem'],
    [ODD_ICON, '.a { & > svg { width: 18px; } }', 'width: 18px'],
    [ODD_ICON, '.a svg { height: 1.1em; }', 'height: 1.1em'],
    [ODD_ICON, '.a { --tab-icon-width: 1.1875rem; }', '--tab-icon-width: 1.1875rem'],
    [ODD_SWITCH, '@container (width >= 33em) { .a { gap: 4px; } }', '@container (width >= 33em)'],
    [ODD_SWITCH, '@container list (20rem <= width < 39rem) {}', '@container list (20rem <= width < 39rem)'],
  ])('reject a style that %s: %s', (reason, css, value) => {
    expect(problemsIn({ './a.css': css }).map(describeProblem)).toEqual([`./a.css:1 ${value} ${reason}`]);
  });

  it('find a raw color in any notation, but no token, link or comment', () => {
    const raw = [
      '#fff',
      '#A3BDF2',
      '#03081888',
      'rgb(255 255 255 / 8%)',
      'hsla(240, 50%, 40%, 0.5)',
      'oklch(0.7 0.1 250)',
    ];
    const css = `/* Once #123456 */ .a { white-space: nowrap; color: var(--color-ink); mask: url(#fade); border-color: currentColor; }`;

    expect(
      rawColors(`${css} .b { background: ${raw.join(', ')}, color-mix(in srgb, black 8%, transparent); }`),
    ).toEqual([...raw, 'black']);
    expect(rawColors('<a href="/#add" className="bg-[#12163a] text-ink" />')).toEqual(['#12163a']);
  });

  it('reject an odd size or stroke on an icon, also under another name or passed as a prop', () => {
    const markup = [
      "import { Check as Tick, X } from 'lucide-react';",
      'export const A = ({ icon: Icon }: Props) => (',
      '  <p className="size-7">',
      '    <Tick className={`size-[1.125em] size-[1.125rem] ${shown}`} strokeWidth={3} />',
      '    <X size={15} />',
      '    <Icon className="sm:size-3.5" />',
      '  </p>',
      ');',
    ].join('\n');

    expect(problemsIn({ './A.tsx': markup }).map(describeProblem)).toEqual([
      `./A.tsx:4 size-[1.125em] ${ODD_ICON}`,
      `./A.tsx:4 size-[1.125rem] ${ODD_ICON}`,
      `./A.tsx:4 strokeWidth={3} ${ODD_STROKE}`,
      `./A.tsx:5 size={15} ${ODD_ICON}`,
      `./A.tsx:6 sm:size-3.5 ${ODD_ICON}`,
    ]);
  });

  it('accept grid steps, 1 and 2 px nudges, tokens, shared rings, local layers and shared switch widths', () => {
    const markup = [
      "import { Check } from 'lucide-react';",
      'export const A = () => (',
      '  <p className="-ml-2 gap-x-3 p-px pt-[calc(0.5rem-1px)] px-[min(1.25rem,20px)] px-compact-gutter mt-[0.2em] z-1 z-(--layer-menu) rounded-inset text-label text-[color:var(--ink)] duration-(--duration-fade) outline-none focus-visible:focus-ring @min-[20rem]/workspace:flex [--focus-ring-color:var(--color-link)]">',
      '    <Check className="size-[min(1.25rem,24px)] shrink-0" size={16} />',
      '  </p>',
      ');',
    ].join('\n');
    const css = [
      '/* A 10px gap once sat here: .a { gap: 10px; } */',
      '.a { gap: 12px 0.25rem; margin: -1px auto; z-index: -1; transition-duration: 0s; font-size: 0.9em; }',
      '.a:focus-visible { outline: none; @apply focus-ring-inset; }',
      '.a > svg { width: 1rem; height: 16px; }',
      '@container workspace (20rem <= width < 40rem) { .a { gap: 4px; } }',
      '@theme { --duration-fade: 160ms; }',
      '@utility focus-ring { outline: 2px solid; outline-offset: 2px; }',
    ].join('\n');

    expect(problemsIn({ './A.tsx': markup, './a.css': css }).map(describeProblem)).toEqual([]);
  });
});
