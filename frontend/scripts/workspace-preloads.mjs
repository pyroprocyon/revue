import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { minifySync } from 'rolldown/utils';
import {
  ACCOUNT_PATH,
  ACES_PATH,
  DECK_ROUTE,
  FORGOT_PASSWORD_PATH,
  HELP_PATH,
  HOME_PATH,
  HOW_IT_WORKS_PATH,
  INVITE_PATH,
  JOIN_PATH,
  LIBRARY_PATH,
  NEW_DECK_PATH,
  PRIVACY_PATH,
  PUBLISHED_PATH,
  REGISTER_PATH,
  REVIEW_TOPIC_ROUTE,
  SET_ROUTE,
  SET_SHARE_ROUTE,
  SETS_PATH,
  SIGN_IN_PATH,
  SIGNUP_EMAIL_PATH,
  START_TOPIC_ROUTE,
  TERMS_PATH,
  TODAY_PATH,
  TRIAL_ROUTE,
  isPositiveLongId,
  isReviewTopic,
} from '../src/shared/navigation/paths.ts';
import { LAST_LEARNER_KEY, SESSION_REVISION_KEY, SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint.ts';
import {
  ACCOUNT_PROFILE_PATH,
  ACES_READ_PATH,
  DECK_LIST_PATH,
  EXAMS_PATH,
  LEARNER_HEADER,
  cardBrowserQuery,
  cardsReadPath,
  collectionPath,
  libraryShelfQuery,
  savedSetsReadPath,
  studyQueuePath,
} from '../src/shared/http/collectionReadPaths.ts';
import { SAVED_SET_LIMIT } from '../src/features/catalog/application/savedSetLimit.ts';
import { pausedReviewKey } from '../src/shared/navigation/learnerBrowserData.ts';
import { startCollectionReads } from '../src/shared/http/collectionStartup.ts';
import { PUBLIC_SESSION_PATH, REVIEWER_PREVIEW_META, trialCardsPath } from '../src/shared/http/publicReadPaths.ts';
import { startPublicReads } from '../src/shared/http/publicStartup.ts';

const workspacePages = {
  [ACCOUNT_PATH]: 'features/account/presentation/AccountPage',
  [ACES_PATH]: 'features/study/presentation/AcesPage',
  [LIBRARY_PATH]: 'features/catalog/presentation/LibraryPage',
  [NEW_DECK_PATH]: 'features/catalog/presentation/NewDeckPage',
  [PUBLISHED_PATH]: 'features/catalog/presentation/PublishedPage',
  [REVIEW_TOPIC_ROUTE]: 'features/study/presentation/ReviewPage',
  [SIGNUP_EMAIL_PATH]: 'features/account/presentation/SignupEmailPage',
  [START_TOPIC_ROUTE]: 'features/study/presentation/ReviewPage',
  [TODAY_PATH]: 'features/study/presentation/TodayOverview',
};

const publicPages = {
  [FORGOT_PASSWORD_PATH]: 'features/account/presentation/ForgotPasswordPage',
  [HOME_PATH]: 'app/pages/LandingPage',
  [HELP_PATH]: 'app/pages/HelpPage',
  [HOW_IT_WORKS_PATH]: 'app/pages/HowItWorksPage',
  [INVITE_PATH]: 'features/account/presentation/JoinPage',
  [JOIN_PATH]: 'features/account/presentation/JoinPage',
  [PRIVACY_PATH]: 'features/account/presentation/PrivacyPage',
  [REGISTER_PATH]: 'features/account/presentation/RegisterPage',
  [SETS_PATH]: 'features/catalog/presentation/SetsPage',
  [SET_ROUTE]: 'features/catalog/presentation/SetPage',
  [SET_SHARE_ROUTE]: 'features/catalog/presentation/SetPage',
  [SIGN_IN_PATH]: 'features/account/presentation/AccountForm',
  [TERMS_PATH]: 'features/account/presentation/TermsPage',
  [TRIAL_ROUTE]: 'features/study/presentation/TrialPage',
};

function moduleFiles(manifest, entry, visited = new Set()) {
  if (visited.has(entry)) return visited;
  const chunk = manifest[entry];
  if (!chunk) throw new Error(`Missing startup chunk ${entry}`);
  visited.add(entry);
  for (const imported of chunk.imports ?? []) moduleFiles(manifest, imported, visited);
  return visited;
}

function preloadRoute(publicRoutes, workspaceRoutes, savedReviewerFiles, signedInHint, libraryPath, priority) {
  const path = location.pathname.replace(/\/$/, '').toLowerCase() || '/';
  const matchesPath = ([pattern]) => new RegExp(pattern).test(path);
  let match = publicRoutes.find(matchesPath);
  if (!match) {
    try {
      if (localStorage.getItem(signedInHint) !== 'true') return;
    } catch {
      return;
    }
    const query = new URLSearchParams(location.search);
    const savedReviewer = path === libraryPath && query.get('shelf') === 'saved' && query.has('set');
    match = savedReviewer ? ['', savedReviewerFiles] : workspaceRoutes.find(matchesPath);
  }
  if (!match) return;
  for (const href of match[1]) {
    const link = document.createElement('link');
    const stylesheet = href.endsWith('.css');
    link.rel = stylesheet ? 'preload' : 'modulepreload';
    if (stylesheet) link.as = 'style';
    link.fetchPriority = priority;
    link.crossOrigin = 'anonymous';
    link.href = href;
    document.head.append(link);
  }
}

function stylesFor(manifest, chunks) {
  return new Set([...chunks].flatMap((id) => manifest[id].css ?? []));
}

function routePreloads(pages, manifest, initial, initialStyles, sharedModules = new Set()) {
  return Object.entries(pages).map(([path, source]) => {
    const pattern = path.replace(/:\w+/g, (parameter) => {
      if (parameter === ':topic') return '(?:deck|set)-[1-9][0-9]{0,18}';
      if (parameter === ':deckId') return '[1-9][0-9]{0,18}';
      return '[^/]+';
    });
    const modules = sharedModules.union(moduleFiles(manifest, `src/${source}.tsx`).difference(initial));
    const scripts = [...modules].map((id) => manifest[id].file);
    const styles = stylesFor(manifest, modules).difference(initialStyles);
    return [new RegExp(`^${pattern}$`).source, [...scripts, ...styles].map((file) => `/${file}`)];
  });
}

export async function writeRoutePreloader(dist, manifest) {
  const indexPath = join(dist, 'index.html');
  const html = await readFile(indexPath, 'utf8');
  const marker = '<!-- workspace-preloads -->';
  const collectionMarker = '<!-- collection-startup -->';
  if (!html.includes(marker)) return;
  const initial = moduleFiles(manifest, 'index.html');
  const initialStyles = stylesFor(manifest, initial);
  const publicModules = moduleFiles(manifest, 'src/app/PublicRoutes.tsx').difference(initial);
  const publicRoutes = routePreloads(publicPages, manifest, initial, initialStyles, publicModules);
  const workspaceRoutes = routePreloads(workspacePages, manifest, initial, initialStyles);
  const deckRoutes = routePreloads(
    { [DECK_ROUTE]: 'features/catalog/presentation/DeckContent' },
    manifest,
    initial,
    initialStyles,
  );
  const [[, savedReviewerFiles]] = routePreloads(
    { [LIBRARY_PATH]: 'features/catalog/presentation/SavedSetBrowser' },
    manifest,
    initial,
    initialStyles,
  );
  const deckPattern = `^${DECK_ROUTE.replace(':deckId', '([1-9][0-9]{0,18})')}$`;
  const startupConfig = {
    signedInHint: SIGNED_IN_HINT_KEY,
    lastLearnerKey: LAST_LEARNER_KEY,
    revisionKey: SESSION_REVISION_KEY,
    profilePath: ACCOUNT_PROFILE_PATH,
    learnerHeader: LEARNER_HEADER,
    deckPattern,
    libraryPath: LIBRARY_PATH,
    deckListPath: DECK_LIST_PATH,
    savedSetLimit: SAVED_SET_LIMIT,
    todayPath: TODAY_PATH,
    examsPath: EXAMS_PATH,
    acesPath: ACES_PATH,
    acesReadPath: ACES_READ_PATH,
    reviewPattern: parameterPattern(REVIEW_TOPIC_ROUTE),
    startPattern: parameterPattern(START_TOPIC_ROUTE),
  };
  const helpers = {
    validId: isPositiveLongId,
    collection: collectionPath,
    cards: cardsReadPath,
    query: cardBrowserQuery,
    shelf: libraryShelfQuery,
    savedSets: savedSetsReadPath,
    studyQueue: studyQueuePath,
    pausedKey: pausedReviewKey,
    validTopic: isReviewTopic,
  };
  const helperSources = Object.entries(helpers).map(([key, helper]) => `${key}:${helper.toString()}`);
  const startReads = `(${startCollectionReads.toString()})(${JSON.stringify(startupConfig)},{${helperSources.join(',')}});`;
  const publicConfig = {
    revisionKey: SESSION_REVISION_KEY,
    sessionPath: PUBLIC_SESSION_PATH,
    publicPatterns: publicRoutes.map(([pattern]) => pattern),
    setPreviewPattern: parameterPattern(SET_ROUTE),
    sharedSetPattern: parameterPattern(SET_SHARE_ROUTE),
    trialPattern: parameterPattern(TRIAL_ROUTE),
    previewMetaName: REVIEWER_PREVIEW_META,
  };
  const startPublic = `(${startPublicReads.toString()})(${JSON.stringify(publicConfig)},{trialCards:${trialCardsPath.toString()}});`;
  const preloadCollections = preloadScript([], deckRoutes, savedReviewerFiles, 'high');
  const preloadWorkspace = preloadScript(publicRoutes, workspaceRoutes, [], 'low');
  await writeFile(
    indexPath,
    html
      .replace(collectionMarker, () => inlineScript(`${startPublic}\n${startReads}\n${preloadCollections}`))
      .replace(marker, () => inlineScript(preloadWorkspace)),
  );

  // The two authenticated card browsers transfer their initial stylesheet with the document.
  // Other routes keep the long-lived stylesheet URL and reuse the browser's asset cache.
  const stylesheetTag = /<link rel="stylesheet" crossorigin href="(\/assets\/[^" ]+\.css)">/;
  const stylesheet = stylesheetTag.exec(html);
  if (!stylesheet || !initialStyles.has(stylesheet[1].slice(1))) {
    throw new Error('Missing verified stylesheet for the card browsers');
  }
  const css = await readFile(join(dist, stylesheet[1].slice(1)), 'utf8');
  if (/<\/style/i.test(css)) throw new Error('The card browser stylesheet cannot be inlined');
  await writeFile(
    join(dist, 'card-browser.html'),
    html
      .replace(collectionMarker, () => inlineScript(`${startReads}\n${preloadCollections}`))
      .replace(marker, '')
      .replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" /><meta name="robots" content="noindex" />')
      .replace(stylesheetTag, () => `<style>${css}</style>`),
  );
}

function parameterPattern(route) {
  const parameters = route.match(/:\w+/g) ?? [];
  if (parameters.length !== 1) throw new Error(`Expected one parameter in ${route}`);
  return new RegExp(`^${route.replace(parameters[0], '([^/]+)')}$`).source;
}

function inlineScript(source) {
  const { code, errors } = minifySync('startup.js', source);
  if (errors.length) throw new Error(`Cannot minify a startup script: ${errors[0].message}`);
  if (/<\/script|<!--/i.test(code)) throw new Error('A startup script cannot be inlined');
  return `<script>${code}</script>`;
}

function preloadScript(publicRoutes, workspaceRoutes, reviewerFiles, priority) {
  const args = [publicRoutes, workspaceRoutes, reviewerFiles, SIGNED_IN_HINT_KEY, LIBRARY_PATH, priority];
  return `(${preloadRoute.toString()})(${args.map((arg) => JSON.stringify(arg)).join(',')});`;
}
