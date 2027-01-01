import { Check, ChevronDown, Copy, MessageSquareText } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AI_CHAT_PROMPT } from '../application/aiChatPrompt';
import { AI_CHAT_HELPER_TITLE } from './AiChatHelperLink';
import type { PromptStatus } from './pasteDraft';
import { indigoGlassOutlineButton, textButton } from '../../../shared/ui/buttonStyles';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { TextareaMirror } from '../../../shared/ui/TextareaMirror';

export const AI_CHAT_REPLY_PLACEHOLDER = 'Paste your AI chat’s cards here';

type StepsProps = Readonly<{ prompt: PromptStatus; onPromptChange: (prompt: PromptStatus) => void }>;

/** Beside the paste box, where the steps and the box both stay in view. */
export function AiChatHelperCard(steps: StepsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-card pearl-card-finish p-5">
      <h2 id={headingId} className="mb-5 text-body font-bold">
        {AI_CHAT_HELPER_TITLE}
      </h2>
      <AiChatSteps {...steps} />
    </section>
  );
}

/** Above the paste box on a phone, where open steps push the box down. */
export function AiChatHelperFold({
  open,
  onOpenChange,
  ...steps
}: StepsProps & Readonly<{ open: boolean; onOpenChange: (open: boolean) => void }>) {
  const headingId = useId();
  const stepsId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="tablet-centered-column mb-3 w-full max-w-study rounded-card pearl-card-finish px-compact-gutter"
    >
      <h2>
        <button
          type="button"
          id={headingId}
          aria-expanded={open}
          aria-controls={stepsId}
          onClick={() => onOpenChange(!open)}
          className="pressable flex min-h-14 w-full items-center gap-3 rounded-control py-2 text-start text-body font-medium"
        >
          <MessageSquareText aria-hidden="true" className="size-6 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 wrap-anywhere">{AI_CHAT_HELPER_TITLE}</span>
          <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      <div id={stepsId} hidden={!open} className="pt-3 pb-4">
        <AiChatSteps {...steps} />
      </div>
    </section>
  );
}

function AiChatSteps({ prompt, onPromptChange }: StepsProps) {
  const [showsPrompt, setShowsPrompt] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const copying = useRef(false);
  const failedPrompt = useRef<HTMLTextAreaElement>(null);
  const failedHere = useRef(false);
  const promptId = useId();
  const copied = prompt === 'copied';

  useEffect(() => {
    if (prompt !== 'failed' || !failedHere.current) return;
    failedPrompt.current?.focus({ preventScroll: true });
    failedPrompt.current?.select();
  }, [prompt]);

  async function copyPrompt() {
    if (copying.current) return;
    copying.current = true;
    try {
      await navigator.clipboard.writeText(AI_CHAT_PROMPT);
      setAnnouncement(copied ? 'Prompt copied again.' : 'Prompt copied.');
      onPromptChange('copied');
    } catch {
      // The clipboard is missing outside HTTPS, and a browser inside another app can block it.
      failedHere.current = true;
      onPromptChange('failed');
    } finally {
      copying.current = false;
    }
  }

  return (
    <>
      <output className="sr-only">{announcement}</output>
      <ol className="grid gap-3 text-label">
        {prompt === 'failed' ? (
          <Step marker="1.">
            <ProblemMessage>Couldn’t copy. Select the whole prompt below, then copy it.</ProblemMessage>
            <div className="mt-2 grid">
              <textarea
                ref={failedPrompt}
                readOnly
                aria-label="Prompt for your AI chat"
                value={AI_CHAT_PROMPT}
                className={`${promptText} col-start-1 row-start-1 resize-none overflow-hidden`}
              />
              <TextareaMirror text={AI_CHAT_PROMPT} className={`${promptText} invisible col-start-1 row-start-1`} />
            </div>
          </Step>
        ) : (
          <Step marker={copied ? <Check className="size-5 text-success" /> : '1.'} besideButton>
            <div
              className={
                copied ? '-mb-3 flex flex-wrap items-center justify-between gap-x-3' : 'grid justify-items-start'
              }
            >
              {copied && <span className="font-semibold">Prompt copied</span>}
              <button
                type="button"
                onClick={() => void copyPrompt()}
                className={copied ? `${textButton} -me-2` : `${indigoGlassOutlineButton} w-full px-2!`}
              >
                {!copied && <Copy aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0" />}
                {copied ? 'Copy again' : 'Copy prompt'}
              </button>
              {!copied && (
                <button
                  type="button"
                  aria-expanded={showsPrompt}
                  aria-controls={promptId}
                  onClick={() => setShowsPrompt(!showsPrompt)}
                  className={`${textButton} -ms-2 gap-1!`}
                >
                  {showsPrompt ? 'Hide the prompt' : 'See the prompt'}
                  <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${showsPrompt ? 'rotate-180' : ''}`} />
                </button>
              )}
              {!copied && (
                <p id={promptId} hidden={!showsPrompt} className={promptText}>
                  {AI_CHAT_PROMPT}
                </p>
              )}
            </div>
          </Step>
        )}
        <Step marker="2." next={prompt !== null}>
          <p className="font-semibold">Paste it in your AI chat</p>
          <p className="text-muted">
            ChatGPT, Gemini or another. It asks for notes, photos, PDFs or just a topic, then your test and how many
            cards.
          </p>
        </Step>
        <Step marker="3." next={prompt !== null}>
          <p className="font-semibold">Paste the finished cards in the box</p>
          <p className="text-muted">AI makes mistakes. Check the cards with your notes or book.</p>
        </Step>
      </ol>
    </>
  );
}

const promptText =
  'w-full rounded-control border border-line bg-accent-soft px-4 py-3 text-label wrap-anywhere whitespace-pre-wrap text-ink';

function Step({
  marker,
  next = true,
  besideButton = false,
  children,
}: Readonly<{ marker: ReactNode; next?: boolean; besideButton?: boolean; children: ReactNode }>) {
  return (
    <li className={`grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 ${besideButton ? '-mt-3' : ''}`}>
      <span
        aria-hidden="true"
        className={`font-bold ${next ? 'text-ink' : 'text-muted'} ${besideButton ? 'flex h-target items-center' : ''}`}
      >
        {marker}
      </span>
      <div className="min-w-0">{children}</div>
    </li>
  );
}
