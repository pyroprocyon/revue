import { SupportLink } from '../../../shared/ui/SupportLink';
import { PolicyPageLayout, PolicySection } from './PolicyPageLayout';

export function TermsPage() {
  return (
    <PolicyPageLayout page="terms">
      <PolicySection title="Using Revue">
        <p>
          Use your own account, keep your password private, and be kind to other learners. Credit your sources. We may
          pause an account that misuses Revue.
        </p>
      </PolicySection>
      <PolicySection title="Cards and results">
        <p>
          Revue is still growing. Features can change and cards can have mistakes, so check the credited sources.
          Practice helps you remember, but we can’t promise an exam or job result.
        </p>
      </PolicySection>
      <PolicySection title="Changes">
        <p>We may change Revue and these terms as it grows. If you keep using Revue after a change, you accept it.</p>
      </PolicySection>
      <PolicySection id="help-and-corrections" title="Help and corrections">
        <p>
          Email us about a card mistake or account help. To delete your account, open Account and choose Delete account.
        </p>
        <SupportLink className="inline-flex min-h-target max-w-full items-center wrap-anywhere" />
      </PolicySection>
    </PolicyPageLayout>
  );
}
