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
        <p>
          If you add a recovery email, we keep it too. We use it only to sign you in and to email you about your
          account, such as a code or a note that your password changed. To change or remove it, open Account and choose
          Recovery email.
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
        <p>
          To delete your account, open Account and choose Delete account. You have 7 days to sign in and change your
          mind. After that, we erase your account and study data, usually within a day.
        </p>
        <p>If you can’t sign in or something needs fixing, email us and we’ll help.</p>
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
          <p>Revue is run by its creator. Signup asks for a recovery email, and you can skip it.</p>
          <p>
            Service providers host Revue, store your data and run our support inbox. They may see your IP address and
            your requests to the app.
          </p>
          <p>
            To stop fake signups and password guessing, we count tries from each internet connection. The count uses a
            scrambled form of your IP address, ends within about a day, and is never saved to your account. When a try
            is refused, a short scrambled code stays in our server logs for about a week.
          </p>
          <p>
            An email service sends our emails. It keeps a copy of each one, with your address, in the United States for
            30 days.
          </p>
          <p>If you email us, we get your email address and message so we can reply.</p>
          <p>
            We keep your data while your account exists. After you delete it, backups can hold a copy for up to about 23
            days from your request. If we have to restore a backup, a waiting deletion can take up to a week longer.
          </p>
          <p>
            For 30 days after your account is gone, we keep a random account ID and the times of the deletion, so a
            restored backup can’t bring your account back.
          </p>
          <p>This notice can change as Revue grows. The latest version is always on this page.</p>
        </div>
      </details>
    </PolicyPageLayout>
  );
}
