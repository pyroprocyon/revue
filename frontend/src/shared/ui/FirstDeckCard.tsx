import { Layers, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { NEW_DECK_PATH, PUBLISHED_PATH } from '../navigation/paths';
import { accentSecondaryButton, indigoGlassButton } from './buttonStyles';
import { MessageCard } from './MessageCard';

const STEPS = ['Name it', 'Add cards', 'Review'];

export function FirstDeckCard({ title, children }: Readonly<{ title: string; children: string }>) {
  return (
    <MessageCard
      icon={Layers}
      title={title}
      details={<FirstDeckSteps />}
      actions={
        <>
          <Link to={PUBLISHED_PATH} className={accentSecondaryButton}>
            Browse reviewers
          </Link>
          <Link to={NEW_DECK_PATH} className={indigoGlassButton}>
            <Plus aria-hidden="true" className="size-5 shrink-0" />
            Create a deck
          </Link>
        </>
      }
    >
      {children}
    </MessageCard>
  );
}

function FirstDeckSteps() {
  return (
    <ol aria-label="How a deck starts" className="first-deck-steps mt-5 short-phone:mt-4">
      {STEPS.map((step, index) => (
        <li key={step}>
          <span aria-hidden="true" className="first-deck-step-marker">
            {index + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}
