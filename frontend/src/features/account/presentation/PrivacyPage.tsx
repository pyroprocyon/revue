import { BookOpen, Gauge, Globe, Mail, Trash2, UserRound } from 'lucide-react';
import { textLink } from '../../../shared/ui/buttonStyles';
import { NewTabNote } from '../../../shared/ui/NewTabNote';
import { PolicyPageLayout } from './PolicyPageLayout';
import { PolicySupportLink, PolicyTopic, PolicyTopicWithDetails } from './PolicyTopic';

const CLOUDFLARE_NOTICE_URL = 'https://www.cloudflare.com/turnstile-privacy-policy/';

export function PrivacyPage() {
  return (
    <PolicyPageLayout page="privacy">
      <PolicyTopicWithDetails
        icon={UserRound}
        title="What we keep"
        summary="Your username, a protected version of your password and, if you add one, a recovery email."
      >
        <p>
          We also keep your account’s dates. We use the email only for signing in and account messages. Cookies keep you
          signed in.
        </p>
      </PolicyTopicWithDetails>
      <PolicyTopicWithDetails
        icon={BookOpen}
        title="Your study activity"
        summary="We use it to run, personalize and improve Revue, and to plan prices."
      >
        <p>
          We save your cards and saved reviewers, your ratings, schedules, quizzes and exams with their results, and how
          you use the app. This lets us run and personalize Revue.
        </p>
        <p>
          We also study everyone’s activity together to improve Revue and its exam predictions, and to plan paid
          features and prices.
        </p>
        <p>
          If you delete cards, your milestones, study days and daily card counts stay. If you remove a saved reviewer,
          your progress stays.
        </p>
        <p>
          If you send a deck to your class, anyone with its link sees your username, the deck and, if you leave it on,
          your exam date. Turn off the link to stop that. Classmates keep the copies they saved.
        </p>
        <p>
          We read a shared deck when people report it or many save it. If you report one, its sender doesn’t see who
          did. We keep your reason for up to 90 days, with your account or, if you’re signed out, a scrambled form of
          your IP address.
        </p>
      </PolicyTopicWithDetails>
      <PolicyTopicWithDetails icon={Trash2} title="Delete your account" summary="You have 7 days to change your mind.">
        <p>
          Open Account and choose Delete account. To change your mind, sign in within 7 days. Then we erase your account
          and study data, usually within a day.
        </p>
        <p>
          After you ask us to delete your account, backups can hold a copy for up to about 30 days. Once the account is
          gone, we keep a random account ID and the deletion times for 30 days, so a backup can’t bring it back.
        </p>
      </PolicyTopicWithDetails>
      <PolicyTopicWithDetails
        icon={Globe}
        title="Other companies"
        summary="They host Revue and store your data outside the Philippines."
      >
        <p>
          Revue is run by its creator. Other companies also run our support inbox. They may see your IP address and
          requests.
        </p>
        <p>
          On Create account, Cloudflare may use your IP address and browser details to check that you’re not a bot, and
          to improve that check.{' '}
          <a href={CLOUDFLARE_NOTICE_URL} target="_blank" rel="noreferrer" className={textLink}>
            Read Cloudflare’s notice
            <NewTabNote />
          </a>
        </p>
        <p>Copies of account emails we send you are kept for 30 days.</p>
      </PolicyTopicWithDetails>
      <PolicyTopicWithDetails
        icon={Gauge}
        title="Counting and security"
        summary="We measure visits and stop password guessing."
      >
        <p>
          We measure page visits and load times without cookies. We count opened links, trials, signups and page crashes
          as daily totals, never who did what. Until you close the tab, your browser remembers the link you came from
          and the reviewers you opened.
        </p>
        <p>
          To stop fake signups, fake reports and password guessing, we count tries for about a day, using a scrambled
          form of your IP address. Failed tries leave a scrambled code in our server logs for about a week.
        </p>
      </PolicyTopicWithDetails>
      <PolicyTopic
        icon={Mail}
        title="Help with your data"
        summary="Need help signing in, a fix or a copy of your data? Email us."
      >
        <PolicySupportLink />
      </PolicyTopic>
      <p className="border-t border-line pt-4 pb-1">
        The latest notice is always here. We save which version you signed up with.
      </p>
    </PolicyPageLayout>
  );
}
