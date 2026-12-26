import { ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PRIVACY_PATH } from '../../../shared/navigation/paths';
import { textLink } from '../../../shared/ui/buttonStyles';
import { NewTabNote } from '../../../shared/ui/NewTabNote';

export function SignupNotes() {
  return (
    <div className="@container mt-2">
      <div className="grid gap-3 border-t border-line pt-4 text-label text-muted">
        <SignupNote icon={ShieldCheck}>
          By signing up, you agree that we use your study activity to personalize and improve Revue.{' '}
          <Link to={PRIVACY_PATH} target="_blank" rel="noreferrer" className={textLink}>
            Privacy notice
            <NewTabNote />
          </Link>
        </SignupNote>
        <SignupNote icon={Users}>Under 18? Ask a parent or guardian first.</SignupNote>
      </div>
    </div>
  );
}

function SignupNote({ icon: Icon, children }: Readonly<{ icon: LucideIcon; children: ReactNode }>) {
  return (
    <p className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2 text-pretty @max-[14rem]:grid-cols-1 @max-[14rem]:gap-1">
      <Icon className="size-5 text-accent" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
