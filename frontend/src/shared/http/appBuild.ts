export const APP_BUILD_META = 'revue-build';
export const APP_BUILD_HEADER = 'X-Revue-Build';

let otherBuild: string | undefined;
const listeners = new Set<() => void>();

export function noteServerBuild(response: Response) {
  const server = response.headers.get(APP_BUILD_HEADER);
  const page = document.querySelector<HTMLMetaElement>(`meta[name="${APP_BUILD_META}"]`)?.content;
  if (!server || !page) return;
  if (server === page) {
    otherBuild = undefined;
    return;
  }
  if (server === otherBuild) return;
  otherBuild = server;
  for (const listener of listeners) listener();
}

export function differentServerBuild() {
  return otherBuild;
}

export function onDifferentServerBuild(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
