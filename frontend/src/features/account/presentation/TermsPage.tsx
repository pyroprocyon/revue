import { SupportLink } from '../../../shared/ui/SupportLink';
import { PolicyPageLayout, PolicySection } from './PolicyPageLayout';

export function TermsPage() {
  return (
    <PolicyPageLayout page="terms">
      <PolicySection title="Using Revue">
        <p>
          Use your own account, keep your password private, credit your sources and be kind to other learners. We may
          pause an account that misuses Revue.
        </p>
        <p>We may change Revue and these terms. If you keep using Revue after a change, you accept it.</p>
      </PolicySection>
      <PolicySection title="Cards and results">
        <p>
          Cards can have mistakes, so check their sources. Practice helps you remember, but we can’t promise an exam or
          job result.
        </p>
      </PolicySection>
      <PolicySection id="help-and-corrections" title="Help and corrections">
        <p>Email us about a card mistake or account help.</p>
        <SupportLink className="lg:-mb-3 inline-flex min-h-target max-w-full items-center wrap-anywhere" />
      </PolicySection>
    </PolicyPageLayout>
  );
}
