import { SupportLink } from '../../../shared/ui/SupportLink';
import { PolicyPageLayout, PolicySection } from './PolicyPageLayout';

export function TermsPage() {
  return (
    <PolicyPageLayout page="terms">
      <PolicySection title="Using Revue">
        <p>Use your own account, keep your password private, and respect other learners and credited sources.</p>
      </PolicySection>
      <PolicySection title="Learning limits">
        <p>
          Revue is in early development. Features may change and cards may contain mistakes. Check the credited sources.
          Practice results don’t guarantee exam or job outcomes.
        </p>
      </PolicySection>
      <PolicySection id="help-and-corrections" title="Help and corrections">
        <p>Email us for card corrections, account help, or removal.</p>
        <SupportLink className="inline-flex min-h-12 max-w-full items-center wrap-anywhere" />
      </PolicySection>
    </PolicyPageLayout>
  );
}
