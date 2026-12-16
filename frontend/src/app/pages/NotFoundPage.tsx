import { Link2Off } from 'lucide-react';
import { Link } from 'react-router';
import { secondaryButton } from '../../shared/ui/buttonStyles';
import { MessageScreen } from '../../shared/ui/MessageScreen';
import { usePublicSession } from '../../shared/navigation/publicSession';
import { TODAY_PATH, HOME_PATH } from '../../shared/navigation/paths';

export function NotFoundPage() {
  const session = usePublicSession();
  const signedIn = session === 'signed-in';
  const homeButton = session !== 'checking' && (
    <Link to={signedIn ? TODAY_PATH : HOME_PATH} className={secondaryButton}>
      {signedIn ? 'Go to Today' : 'Go to the home page'}
    </Link>
  );
  return (
    <MessageScreen title="Page not found" icon={Link2Off} action={homeButton}>
      Check the link for typos.
    </MessageScreen>
  );
}
