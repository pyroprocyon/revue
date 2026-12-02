export function SearchResultStatus({
  children,
  hasMatches = false,
}: Readonly<{ children: string; hasMatches?: boolean }>) {
  return <output className={hasMatches ? 'sr-only' : 'no-search-results'}>{children}</output>;
}
