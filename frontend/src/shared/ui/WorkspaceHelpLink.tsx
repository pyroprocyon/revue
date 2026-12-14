import { CircleHelp } from 'lucide-react';
import { NavLink } from 'react-router';
import { HELP_PATH } from '../navigation/paths';
import { OPENED_FROM_WORKSPACE } from '../navigation/routeState';
import { BrandMark } from './BrandMark';
import { PinnedFill } from './PinnedFill';

export function WorkspaceHelpLink({
  phoneHeader = false,
  showLabelOnPhone = false,
}: Readonly<{ phoneHeader?: boolean; showLabelOnPhone?: boolean }>) {
  const placement = phoneHeader
    ? 'w-target shrink-0 justify-center @min-[40rem]/workspace:hidden'
    : 'workspace-help aria-[current=page]:bg-accent-soft';
  const hideOnPhone = showLabelOnPhone ? undefined : '@max-[40rem]/workspace:hidden';
  return (
    <NavLink
      to={HELP_PATH}
      state={OPENED_FROM_WORKSPACE}
      aria-label="Help"
      title="Help"
      className={`pressable header-link ${placement}`}
    >
      {(phoneHeader || !showLabelOnPhone) && (
        <span className="hidden @max-[40rem]/workspace:block">
          <BrandMark />
        </span>
      )}
      {!phoneHeader && (
        <>
          <CircleHelp aria-hidden="true" className={hideOnPhone} />
          <span className={hideOnPhone}>Help</span>
          <PinnedFill />
        </>
      )}
    </NavLink>
  );
}
