import { Layers, Mail, RotateCcw, Target, UserRound } from 'lucide-react';
import { PolicyPageLayout } from './PolicyPageLayout';
import { PolicySupportLink, PolicyTopic } from './PolicyTopic';

export function TermsPage() {
  return (
    <PolicyPageLayout page="terms">
      <PolicyTopic
        icon={UserRound}
        title="Your account"
        summary="Use your own, keep the password private and be kind. We may pause an account that misuses Revue."
      />
      <PolicyTopic
        icon={Layers}
        title="Cards"
        summary="They can have mistakes, so check their sources. Credit the sources you use."
      />
      <PolicyTopic
        icon={Target}
        title="Results"
        summary="Practice helps you remember, but we can’t promise an exam or job result."
      />
      <PolicyTopic
        icon={RotateCcw}
        title="Changes"
        summary="Revue and these terms can change. If you keep using Revue, you accept the change."
      />
      <PolicyTopic icon={Mail} title="Help and corrections" summary="Email us about a card mistake or your account.">
        <PolicySupportLink />
      </PolicyTopic>
    </PolicyPageLayout>
  );
}
