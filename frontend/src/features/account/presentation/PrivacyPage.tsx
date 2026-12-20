import { DisclosureChevron, disclosureRow, disclosureWithoutMarker } from '../../../shared/ui/Disclosure';
import { TERMS_PATH } from '../../../shared/navigation/paths';
import { PolicyCrossLink, PolicyPageLayout, PolicySection } from './PolicyPageLayout';

export function PrivacyPage() {
  return (
    <PolicyPageLayout page="privacy">
      <PolicySection title="What we keep">
        <p>
          We keep your username, a protected version of your password, and the dates of your account. Cookies keep you
          signed in.
        </p>
      </PolicySection>
      <PolicySection title="What we do with your study activity">
        <p>
          We save your reviewers, ratings, study dates and review schedules, your quiz and exam names, dates and
          results, and how you use the app. We use this to run Revue, personalize your experience and improve the app.
          Your results improve exam predictions. Sharing a reviewer never shares your account.
        </p>
        <p>If you remove a saved reviewer, your progress stays. You can pick it up again later.</p>
      </PolicySection>
      <PolicySection title="Fix or remove your data">
        <p>Email us and we’ll help.</p>
        <PolicyCrossLink to={`${TERMS_PATH}#help-and-corrections`}>Contact us</PolicyCrossLink>
      </PolicySection>
      <details className="group border-t border-line">
        <summary
          className={`${disclosureRow} ${disclosureWithoutMarker} justify-between gap-2 rounded-inset py-3 text-label font-semibold text-accent focus-visible:focus-ring`}
        >
          <span className="wrap-anywhere">More privacy details</span>
          <DisclosureChevron />
        </summary>
        <div className="space-y-3 pb-2 text-label">
          <p>
            Revue is run by its creator. Signup doesn’t ask for an email address for now. That will change, and we’ll
            update this notice when it does.
          </p>
          <p>
            Service providers host Revue, store your data and run our support inbox. They may see your IP address and
            your requests to the app.
          </p>
          <p>If you email us, we get your email address and message so we can reply.</p>
          <p>
            We keep your data while your account exists. If you ask us to remove it, we’ll tell you how long it takes
            and whether copies stay in backups.
          </p>
          <p>This notice can change as Revue grows. The latest version is always on this page.</p>
        </div>
      </details>
    </PolicyPageLayout>
  );
}
