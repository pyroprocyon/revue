import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ACCOUNT_PATH,
  HELP_PATH,
  HOW_IT_WORKS_PATH,
  INVITE_PATH,
  JOIN_PATH,
  NEW_DECK_PATH,
  PRIVACY_PATH,
  PUBLISHED_PATH,
  REGISTER_PATH,
  REVIEW_TOPIC_ROUTE,
  SET_ROUTE,
  SET_SHARE_ROUTE,
  SETS_PATH,
  SIGN_IN_PATH,
  START_TOPIC_ROUTE,
  TERMS_PATH,
  TODAY_PATH,
  TRIAL_ROUTE,
} from '../src/shared/navigation/paths.ts';
import { SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint.ts';

const workspacePages = {
  [ACCOUNT_PATH]: 'features/account/presentation/AccountPage',
  [NEW_DECK_PATH]: 'features/catalog/presentation/NewDeckPage',
  [PUBLISHED_PATH]: 'features/catalog/presentation/PublishedPage',
  [REVIEW_TOPIC_ROUTE]: 'features/study/presentation/ReviewPage',
  [START_TOPIC_ROUTE]: 'features/study/presentation/ReviewPage',
  [TODAY_PATH]: 'features/study/presentation/TodayOverview',
};

const publicPages = {
  [HELP_PATH]: 'app/pages/HelpPage',
  [HOW_IT_WORKS_PATH]: 'app/pages/HowItWorksPage',
  [INVITE_PATH]: 'features/account/presentation/AccountForm',
  [JOIN_PATH]: 'features/account/presentation/JoinPage',
  [PRIVACY_PATH]: 'features/account/presentation/PrivacyPage',
  [REGISTER_PATH]: 'features/account/presentation/AccountForm',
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

function preloadRoute(publicRoutes, workspaceRoutes, signedInHint) {
  const path = location.pathname.replace(/\/$/, '').toLowerCase();
  const matchesPath = ([pattern]) => new RegExp(pattern).test(path);
  let match = publicRoutes.find(matchesPath);
  if (!match) {
    try {
      if (localStorage.getItem(signedInHint) !== 'true') return;
    } catch {
      return;
    }
    match = workspaceRoutes.find(matchesPath);
  }
  if (!match) return;
  for (const href of match[1]) {
    const link = document.createElement('link');
    const stylesheet = href.endsWith('.css');
    link.rel = stylesheet ? 'preload' : 'modulepreload';
    if (stylesheet) link.as = 'style';
    link.fetchPriority = 'low';
    link.crossOrigin = 'anonymous';
    link.href = href;
    document.head.append(link);
  }
}

function stylesFor(manifest, chunks) {
  return new Set([...chunks].flatMap((id) => manifest[id].css ?? []));
}

function routePreloads(pages, manifest, initial, initialStyles) {
  return Object.entries(pages).map(([path, source]) => {
    const pattern = path.replace(/:\w+/g, (parameter) =>
      parameter === ':topic' ? '(?:deck|set)-[1-9][0-9]{0,18}' : '[^/]+',
    );
    const modules = moduleFiles(manifest, `src/${source}.tsx`).difference(initial);
    const scripts = [...modules].map((id) => manifest[id].file);
    const styles = path === TRIAL_ROUTE ? stylesFor(manifest, modules).difference(initialStyles) : [];
    return [new RegExp(`^${pattern}$`).source, [...scripts, ...styles].map((file) => `/${file}`)];
  });
}

export async function writeRoutePreloader(dist, manifest) {
  const indexPath = join(dist, 'index.html');
  const html = await readFile(indexPath, 'utf8');
  const marker = '<!-- workspace-preloads -->';
  if (!html.includes(marker)) return;
  const initial = moduleFiles(manifest, 'index.html');
  const initialStyles = stylesFor(manifest, initial);
  const publicRoutes = routePreloads(publicPages, manifest, initial, initialStyles);
  const workspaceRoutes = routePreloads(workspacePages, manifest, initial, initialStyles);
  const script = `(${preloadRoute.toString()})(${JSON.stringify(publicRoutes)},${JSON.stringify(workspaceRoutes)},${JSON.stringify(SIGNED_IN_HINT_KEY)});\n`;
  await writeFile(indexPath, html.replace(marker, `<script>${script}</script>`));
}
