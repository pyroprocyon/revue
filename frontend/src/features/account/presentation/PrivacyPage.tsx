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
          We keep your username, a protected version of your password, your account’s dates and, if you add one, your
          recovery email. We use that email only for signing in and for messages about your account. Cookies keep you
          signed in.
        </p>
      </PolicySection>
      <PolicySection title="Your study activity">
        <p>
          We save your decks and cards, saved reviewers, ratings and review schedules, the quizzes and exams you add
          with their results, and how you use the app. We use this to run Revue and personalize your experience. We also
          study everyone’s activity together to improve the app and its exam predictions, and to plan paid features and
          prices.
        </p>
        <p>
          Sharing a reviewer never shares your account. If you remove a saved reviewer, your progress stays. If you
          delete cards, your milestones, the days you studied and your daily card counts stay.
        </p>
      </PolicySection>
      <PolicySection title="Delete your account">
        <p>
          Open Account and choose Delete account. You have 7 days to sign in and change your mind. Then we erase your
          account and study data, usually within a day.
        </p>
        <p>Can’t sign in, need your data fixed, or want a copy of it? Email us.</p>
        <PolicyCrossLink to={`${TERMS_PATH}#help-and-corrections`} className="lg:-mb-3">
          Contact us
        </PolicyCrossLink>
      </PolicySection>
      <details className="group border-t border-line lg:not-open:-mb-3">
        <summary
          className={`${disclosureRow} ${disclosureWithoutMarker} justify-between gap-2 rounded-inset py-3 lg:py-4 text-label font-semibold text-accent focus-visible:focus-ring`}
        >
          <span className="wrap-anywhere">More privacy details</span>
          <DisclosureChevron />
        </summary>
        <div className="space-y-3 pb-2 text-label lg:pb-0">
          <p>
            Revue is run by its creator. Other companies host it, store your data outside the Philippines and run our
            support inbox. They may see your IP address and your requests to the app.
          </p>
          <p>We measure which pages are opened and how fast they load, without cookies.</p>
          <p>
            We count how often links are opened, trials are started and finished, and accounts are created, by reviewer
            and by where the link was posted. For these counts we save only daily totals, never who did what. Until you
            close the tab, your browser remembers the link you came from and which reviewers you opened and tried, so
            each is counted once.
          </p>
          <p>
            To stop fake signups and password guessing, we count tries from each internet connection, using a scrambled
            form of your IP address. The count ends within about a day. A wrong password or refused try leaves a short
            scrambled code in our server logs for about a week. Neither is saved to your account.
          </p>
          <p>
            On the Create account page, we may ask Cloudflare to check that you’re not a bot. It gets your IP address
            and browser details, and also uses them to improve its check.{' '}
            <a href={CLOUDFLARE_NOTICE_URL} target="_blank" rel="noreferrer" className={textLink}>
              Read Cloudflare’s notice
              <NewTabNote />
            </a>
          </p>
          <p>Our email service keeps a copy of each account email we send you for 30 days.</p>
          <p>
            After you ask us to delete your account, backups can hold a copy for up to about 30 days. Once the account
            is gone, we keep a random account ID and the deletion times for 30 days, so a restored backup can’t bring it
            back.
          </p>
          <p>
            This notice can change. The latest version is always here. When you create an account, we save which version
            applied.
          </p>
        </div>
      </details>
    </PolicyPageLayout>
  );
}
