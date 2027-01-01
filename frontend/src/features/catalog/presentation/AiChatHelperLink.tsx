import { ChevronRight, MessageSquareText } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router';
import { pasteCardsPath } from '../../../shared/navigation/paths';
import { OPENED_FOR_AI_CHAT } from '../../../shared/navigation/routeState';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';

export const AI_CHAT_HELPER_TITLE = 'Make cards with your AI chat';
const AI_CHAT_HELPER_HINT = 'Start from your notes or a topic';

/** Apart from the helper's steps, so opening a deck doesn't download the prompt. */
export function AiChatHelperLink({ deckId }: Readonly<{ deckId: string }>) {
  const id = useId();
  return (
    <Link
      to={pasteCardsPath(deckId)}
      state={OPENED_FOR_AI_CHAT}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-hint`}
      className={`${accentSecondaryButton} w-full max-w-full px-4! py-2! text-start`}
    >
      <MessageSquareText aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span id={`${id}-title`} className="block">
          {AI_CHAT_HELPER_TITLE}
        </span>
        <span id={`${id}-hint`} className="block text-label font-normal text-muted">
          {AI_CHAT_HELPER_HINT}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}
