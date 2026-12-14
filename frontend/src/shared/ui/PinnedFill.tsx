import { usePageFramingSoft } from './PublicPageSurface';

export function PinnedFill() {
  const soft = usePageFramingSoft();
  return (
    <span className="pinned-fill" aria-hidden="true">
      <span className="pinned-backdrop" data-page-framing={soft ? 'soft' : undefined} />
    </span>
  );
}
