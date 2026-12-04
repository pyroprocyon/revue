import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';

// Measured November 17, 2026: these libraries are 109.6 KB of the 151.8 KB gzipped script. In their own
// chunk, a returning learner's browser keeps them cached across a deploy that changes only app code.
const RARELY_CHANGING_LIBRARIES = /node_modules[\\/](react|react-dom|react-router|scheduler|@tanstack)[\\/]/;
const COMMON_ICONS =
  /(?:[\\/]icons[\\/](?:plus|chevron-down|play|layers|layers-2|x|party-popper|chevron-left|chevron-right|arrow-right|book-open-text|check|link-2|search|lightbulb)\.mjs|[\\/]FlashcardsIcon\.ts)$/;
const ICON_RUNTIME =
  /[\\/]lucide-react[\\/]dist[\\/]esm[\\/](?:createLucideIcon|Icon|context|shared[\\/]src[\\/](?:build|utils)[\\/][^\\/]+)\.mjs$/;
const DECK_CONTROL_ICONS = /[\\/]icons[\\/](?:circle-pause|clock|ellipsis|pencil|trash)\.mjs$/;
const CARD_LIST_CONTROLS =
  /[\\/]catalog[\\/]presentation[\\/](?:CardActionButton|CardBrowserParts|CardListRow|CardListTools|DeckActionModal|DeckSearch|DeckWriteProblem|DeferredCardActions|cardBrowserLayout|rowSelection|useActionLongPress|useTwoPanes)\.tsx?$/;
const CATALOG_STARTUP =
  /[\\/]src[\\/]features[\\/]catalog[\\/](?:application[\\/]decks\.ts|presentation[\\/]LibraryProvider\.tsx)$/;
const APP_HELPERS =
  /[\\/]src[\\/]shared[\\/](?:randomUuid|navigation[\\/](?:paths|publicSession|sessionChanges)|http[\\/]sameOriginRequest|product[\\/]studyRules)\.tsx?$/;
const SHARED_UI_HELPERS =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:BrandMark|buttonStyles|Disclosure|EmptyStatePanel|FocusRequestContext|IconButton|InlineConfirmation|LayoutParts|SearchField|SearchResultStatus|useActionFrame|useFirstLoadNotice)\.tsx?$/;
const SHARED_UI_PATTERNS = /[\\/]src[\\/]shared[\\/]ui[\\/](?:CardDetailContent|NativeDialog|SegmentedChoice)\.tsx?$/;
const KEYBOARD_UI =
  /[\\/]src[\\/]shared[\\/]ui[\\/](?:observeTouchPointer|textEntryField|useFocusWithoutPageScroll|useSoftwareKeyboard)\.ts$/;
const STUDY_LAYOUT_PARTS = /[\\/]src[\\/]features[\\/]study[\\/]presentation[\\/]StudyCompletionPanel\.tsx$/;
const FORM_FIELDS =
  /[\\/]src[\\/](?:features[\\/]catalog[\\/]presentation[\\/]TextField|shared[\\/]ui[\\/](?:FieldLayout|TextareaMirror))\.tsx$/;

// One config for Vite and Vitest, so tests compile code the same way the app build does.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'API_PROXY_');
  const backend = env.API_PROXY_TARGET || 'http://127.0.0.1:8080';
  return {
    plugins: [react(), tailwindcss()],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor', test: RARELY_CHANGING_LIBRARIES },
              {
                name: 'app-helpers',
                test: (id) =>
                  APP_HELPERS.test(id) ||
                  SHARED_UI_HELPERS.test(id) ||
                  SHARED_UI_PATTERNS.test(id) ||
                  KEYBOARD_UI.test(id) ||
                  STUDY_LAYOUT_PARTS.test(id) ||
                  CATALOG_STARTUP.test(id) ||
                  COMMON_ICONS.test(id) ||
                  ICON_RUNTIME.test(id),
                includeDependenciesRecursively: false,
              },
              {
                name: 'deck-controls',
                test: (id) => DECK_CONTROL_ICONS.test(id) || CARD_LIST_CONTROLS.test(id),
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
    },
  };
});
