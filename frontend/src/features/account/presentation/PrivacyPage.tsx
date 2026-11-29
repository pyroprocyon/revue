import { ChevronDown } from 'lucide-react';
import { TERMS_PATH } from '../../../shared/navigation/paths';
import { PolicyCrossLink, PolicyPageLayout, PolicySection } from './PolicyPageLayout';

export function PrivacyPage() {
  return (
    <PolicyPageLayout page="privacy">
      <PolicySection title="Account and sign-in">
        <p>
          We store your username, a protected version of your password, and account dates such as when you signed up.
          Cookies keep you signed in. Your browser remembers your sign-in so Revue opens the right page.
        </p>
      </PolicySection>
      <PolicySection title="Study data">
        <p>
          We save your reviewers, ratings, study dates, and review schedules. Typed answers stay in your browser. We
          don’t save public trial attempts. Sharing a reviewer doesn’t share your account.
        </p>
        <p>Removing a saved reviewer keeps your progress, so you can resume after saving it again.</p>
      </PolicySection>
      <PolicySection title="Data requests">
        <p>You can request a copy, correction, or removal of your data.</p>
        <PolicyCrossLink to={`${TERMS_PATH}#help-and-corrections`}>Contact us</PolicyCrossLink>
      </PolicySection>
      <details className="group border-t border-line">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-3 text-support font-semibold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="wrap-anywhere">More privacy details</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="space-y-3 pb-2 text-support">
          <p>
            Revue is run by its creator. Signup doesn’t ask for an email address. We may still have signup confirmations
            from earlier pilots.
          </p>
          <p>
            A hosting provider runs Revue, a database provider stores account and Library data, and an email provider
            hosts the support inbox. The hosting provider’s logs may include your IP address and requests to Revue.
          </p>
          <p>If you email us, we receive your email address and message so we can reply.</p>
          <p>
            We keep account information and saved reviewers while you participate. There’s no automatic deletion. If you
            request removal, we’ll explain the timing and whether copies remain in backups.
          </p>
        </div>
      </details>
    </PolicyPageLayout>
  );
}
