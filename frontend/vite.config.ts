import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { minifySync } from 'rolldown/utils';
import { loadEnv, type Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import supportedBrowsers from './supported-browsers.json' with { type: 'json' };
import { appearanceStartupScript } from './src/shared/ui/appearance.ts';

const APPEARANCE_MARKER = '<!-- appearance -->';

function appearanceStartup(): Plugin {
  const { code, errors } = minifySync('appearance.js', appearanceStartupScript());
  if (errors.length) throw new Error(`Cannot minify the appearance script: ${errors[0].message}`);
  if (/<\/script|<!--/i.test(code)) throw new Error('The appearance script cannot be inlined');
  return {
    name: 'appearance-startup',
    transformIndexHtml(html) {
      if (!html.includes(APPEARANCE_MARKER)) throw new Error('index.html has no appearance marker');
      return html.replace(APPEARANCE_MARKER, () => `<script>${code}</script>`);
    },
  };
}

// Browsers keep a tab icon by its address and may not check it again, so a changed icon needs a new address.
function iconAddresses(): Plugin {
  return {
    name: 'icon-addresses',
    transformIndexHtml(html) {
      return html.replace(/(<link rel="(?:icon|apple-touch-icon)"[^>]* href=")([^"]+)/g, (_, start, path) => {
        const icon = readFileSync(new URL(`./public${path}`, import.meta.url));
        return `${start}${path}?v=${createHash('sha256').update(icon).digest('hex').slice(0, 12)}`;
      });
    },
  };
}

// A returning learner can reuse this chunk across deploys that change only app code.
const RARELY_CHANGING_LIBRARIES = /node_modules[\\/](preact|react-router|history|@tanstack)[\\/]/;
const COMMON_ICONS =
  /[\\/]icons[\\/](?:plus|chevron-down|play|layers|layers-2|x|party-popper|chevron-left|chevron-right|arrow-right|book-open-text|check|link-2|search|lightbulb|circle-alert|circle-pause|clock|trash)\.mjs$/;
const FLASHCARDS_ICON = /[\\/]FlashcardsIcon\.ts$/;
const ICON_RUNTIME =
  /[\\/]lucide-react[\\/]dist[\\/]esm[\\/](?:createLucideIcon|Icon|context|shared[\\/]src[\\/](?:build|utils)[\\/][^\\/]+)\.mjs$/;
const DECK_CONTROL_ICONS = /[\\/]icons[\\/](?:ellipsis|message-square-text|pencil|target)\.mjs$/;
const CARD_LIST_CONTROLS =
  /[\\/]catalog[\\/]presentation[\\/](?:ActionRows|AiChatHelperLink|CardBrowserParts|CardDeletionNotices|CardListTools|DeckToolbar|DeckSearch|DeckMoreMenu|DeckWriteProblem|DeferredCardActions|DeferredFocusPractice|PracticeEntry|cardBrowserLayout|rowSelection)\.tsx?$/;
const CARD_LIST_LAYOUT_HOOKS =
  /[\\/]catalog[\\/]presentation[\\/]use(?:ActionLongPress|MeasuredHeight|StudySidePlacement|TwoPanes)\.ts$/;
const ACTION_SHEET = /[\\/]shared[\\/]ui[\\/](?:DeckActionModal|sheetSpring|useActionSheet)\.tsx?$/;
const SAVED_REVIEWER_CONTROLS =
  /[\\/]src[\\/](?:features[\\/]catalog[\\/]presentation[\\/](?:RemoveSetAction|useSetReviewPause)|shared[\\/]ui[\\/]useStillMounted)\.tsx?$/;
const CATALOG_STARTUP =
  /[\\/]src[\\/]features[\\/]catalog[\\/](?:application[\\/](?:decks|publicContent)\.ts|presentation[\\/]LibraryProvider\.tsx)$/;
const NAVIGATION_HELPERS =
  /[\\/]src[\\/]shared[\\/]navigation[\\/](?:learnerBrowserData|paths|publicSession|sessionChanges|signedInHint)\.tsx?$/;
const APP_HELPERS =
  /[\\/]src[\\/]shared[\\/](?:randomUuid|http[\\/](?:sameOriginRequest|collectionReadPaths|collectionStartup|publicReadPaths|publicStartup|appBuild)|product[\\/]studyRules)\.tsx?$/;
const SHARED_UI_HELPERS =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:BrandMark|buttonStyles|Disclosure|FocusRequestContext|IconButton|InlineConfirmation|InlineWarning|LayoutParts|openModalDialog|SearchField|SearchResultStatus|useActionFrame|useCloseWhenOutside|useFirstLoadNotice|useRepeatedTapGuard|useStillMounted)\.tsx?$/;
const SHARED_UI_PATTERNS =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:bulkSelectionStyles|CardDetailContent|CloseButton|ContentListRow|FocusKeepingButton|heartShape|IconTile|InlineRetryPanel|LoadProblemCard|MessageCard|NativeDialog|NavigationLink|SegmentedChoice)\.tsx?$/;
const KEYBOARD_UI =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:observeTouchPointer|textEntryField|useFocusWithoutPageScroll|useSoftwareKeyboard|useTouchFieldVisibility)\.ts$/;
const STUDY_LAYOUT_PARTS = /[\\/]src[\\/]features[\\/]study[\\/]presentation[\\/]StudyCompletionPanel\.tsx$/;
const FORM_FIELDS =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:FieldLayout|SupportLink|TextareaMirror|TextField|useFirstInput)\.tsx?$/;

// The iOS version in supported-browsers.json is the maintainer's decision, and Tailwind 4 needs Firefox 128 or newer.
const BUILD_TARGET_NAMES: Partial<Record<string, string>> = { safari_ios: 'ios' };
const BUILD_TARGET = Object.entries(supportedBrowsers).map(
  ([browser, version]) => `${BUILD_TARGET_NAMES[browser] ?? browser}${version}`,
);

// Development keeps React Fast Refresh. Browser checks exercise the smaller packaged renderer.
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', 'API_PROXY_');
  const backend = env.API_PROXY_TARGET || 'http://127.0.0.1:8080';
  return {
    plugins: [react(), tailwindcss(), appearanceStartup(), iconAddresses()],
    resolve:
      command !== 'build'
        ? undefined
        : {
            alias: [
              { find: /^react$/, replacement: new URL('./src/shared/react-compat.mjs', import.meta.url).pathname },
              { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
              { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
              { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
              { find: /^react-dom\/test-utils$/, replacement: 'preact/test-utils' },
              { find: /^react-dom$/, replacement: 'preact/compat' },
            ],
          },
    build: {
      target: BUILD_TARGET,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor', test: RARELY_CHANGING_LIBRARIES },
              {
                name: 'app-helpers',
                test: (id) =>
                  NAVIGATION_HELPERS.test(id) ||
                  APP_HELPERS.test(id) ||
                  SHARED_UI_HELPERS.test(id) ||
                  SHARED_UI_PATTERNS.test(id) ||
                  KEYBOARD_UI.test(id) ||
                  STUDY_LAYOUT_PARTS.test(id) ||
                  CATALOG_STARTUP.test(id) ||
                  COMMON_ICONS.test(id) ||
                  FLASHCARDS_ICON.test(id) ||
                  ICON_RUNTIME.test(id),
                includeDependenciesRecursively: false,
              },
              {
                name: 'deck-controls',
                test: (id) =>
                  DECK_CONTROL_ICONS.test(id) ||
                  CARD_LIST_CONTROLS.test(id) ||
                  CARD_LIST_LAYOUT_HOOKS.test(id) ||
                  ACTION_SHEET.test(id),
                includeDependenciesRecursively: false,
              },
              {
                name: 'saved-reviewer',
                test: SAVED_REVIEWER_CONTROLS,
                includeDependenciesRecursively: false,
              },
              {
                name: 'form-fields',
                test: FORM_FIELDS,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': backend,
        '/actuator': backend,
      },
    },
    test: {
      environment: 'jsdom',
      exclude: [...configDefaults.exclude, 'e2e/**'],
      setupFiles: ['./src/test/setup.ts'],
      reporters: [...configDefaults.reporters, ['junit', { outputFile: 'node_modules/.vitest/junit.xml' }]],
      // Vitest turns a CSS import into an empty string unless it matches here, even one that asks for ?raw.
      css: { include: [/\.css\?raw$/] },
      // Tests run beside the backend suite on CI and beside browser tests in the local gate. On
      // December 7, 2026, the paste import tests took 33.0 s on CI against about 3.9 s locally. On December 10, tests
      // that take 1 to 1.5 s alone ran past Vitest's default 5 s limit in the local gate and under 48 busy loops. The
      // limit stays above the 20 s that one wait in src/test/setup.ts may take.
      testTimeout: 60_000,
    },
  };
});
