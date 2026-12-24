import { DisclosureChevron, disclosureRow, disclosureWithoutMarker } from '../../../shared/ui/Disclosure';
import { TERMS_PATH } from '../../../shared/navigation/paths';
import { textLink } from '../../../shared/ui/buttonStyles';
import { NewTabNote } from '../../../shared/ui/NewTabNote';
import { PolicyCrossLink, PolicyPageLayout, PolicySection } from './PolicyPageLayout';

const CLOUDFLARE_NOTICE_URL = 'https://www.cloudflare.com/turnstile-privacy-policy/';

export function PrivacyPage() {
  return (
    <PolicyPageLayout page="privacy">
      <PolicySection title="What we keep">
        <p>
          We keep your username, your account’s dates, a protected version of your password, and your recovery email if
          you add one. We use that email only to sign you in and to email you about your account. Cookies keep you
          signed in.
        </p>
      </PolicySection>
      <PolicySection title="Your study activity">
        <p>
          We save your reviewers, ratings, study dates and review schedules, your quiz and exam names, dates and
          results, and how you use the app. We use this to run Revue, personalize your experience, and improve the app
          and its exam predictions.
        </p>
        <p>Sharing a reviewer never shares your account. If you remove a saved reviewer, your progress stays.</p>
      </PolicySection>
      <PolicySection title="Delete your account">
        <p>
          Open You, then Account, and choose Delete account. You have 7 days to sign in and change your mind. Then we
          erase your account and study data, usually within a day.
        </p>
        <p>Can’t sign in, or need your data fixed? Email us.</p>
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
            Revue is run by its creator. Service providers host it, store your data and run our support inbox. They may
            see your IP address and your requests to the app.
          </p>
          <p>
            To stop fake signups and password guessing, we count tries from each internet connection, using a scrambled
            form of your IP address. The count ends within about a day and is never saved to your account. A refused try
            leaves a short scrambled code in our server logs for about a week.
          </p>
          <p>
            On the Create account page, we may ask Cloudflare to check that you’re not a bot. Cloudflare gets your IP
            address and details about your browser, and also uses them to improve its bot check.{' '}
            <a href={CLOUDFLARE_NOTICE_URL} target="_blank" rel="noreferrer" className={textLink}>
              Read Cloudflare’s notice
              <NewTabNote />
            </a>
          </p>
          <p>
            Our email service keeps a copy of each email we send you, with your address, in the United States for 30
            days. If you email us, we use your address and message to reply.
          </p>
          <p>
            After you delete your account, backups can hold a copy for up to about 23 days from your request. If we
            restore a backup, a waiting deletion can take up to a week longer.
          </p>
          <p>
            For 30 days after your account is gone, we keep a random account ID and the times of the deletion, so a
            restored backup can’t bring it back.
          </p>
          <p>This notice can change. The latest version is always on this page.</p>
        </div>
      </details>
    </PolicyPageLayout>
  );
}
