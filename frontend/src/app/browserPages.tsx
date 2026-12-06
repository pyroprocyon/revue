import type { ReactElement } from 'react';
import { Route } from 'react-router';

export function mountBrowserPages<Paths extends Record<string, string>>(
  paths: Paths,
  pages: NoInfer<{ [Id in keyof Paths]: ReactElement }>,
) {
  const ids = Object.keys(paths) as (keyof Paths & string)[];
  return ids.map((id) => <Route key={id} path={paths[id]} element={pages[id]} />);
}
