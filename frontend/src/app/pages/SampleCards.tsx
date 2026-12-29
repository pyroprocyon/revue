import {
  Atom,
  Brain,
  Calculator,
  ChartColumn,
  ChartLine,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Microscope,
  RotateCw,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { memo, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { glassIconButton } from '../../shared/ui/buttonStyles';
import { IconButton } from '../../shared/ui/IconButton';
import { HowItWorksCard } from './HowItWorksCard';
import { useCardWheel } from './useCardWheel';

type Sample = { subject: string; icon: LucideIcon; question: string; answer: string; reason: string };

const SAMPLES: Sample[] = [
  {
    subject: 'Statistics',
    icon: ChartColumn,
    question: 'Quiz scores ng tropa: 70, 75, 80, 95, 100. Ano yung median?',
    answer: '80',
    reason: 'Yun ang nasa gitna pag inayos mo from lowest to highest.',
  },
  {
    subject: 'Chemistry',
    icon: FlaskConical,
    question: 'Anong pH ng pure water sa 25°C?',
    answer: '7',
    reason: 'Neutral, ibig sabihin hindi acidic at hindi rin basic.',
  },
  {
    subject: 'Physics',
    icon: Atom,
    question: 'Bakit laging nauuna yung kidlat sa kulog?',
    answer: 'Mas mabilis ang light',
    reason: 'Sabay yung kidlat at kulog, pero mas mabagal ang sound.',
  },
  {
    subject: 'Economics',
    icon: ChartLine,
    question: 'Nagmahal yung milk tea, kaya konti na lang ang bumibili. Anong law yan?',
    answer: 'Law of demand',
    reason: 'Mas mahal, mas konti ang bibili. Mas mura, mas marami.',
  },
  {
    subject: 'Biology',
    icon: Microscope,
    question: 'Alin ang totoong berry, saging o strawberry?',
    answer: 'Saging',
    reason: 'Sa totoong berry, nasa loob ang buto. Sa strawberry, nasa labas.',
  },
  {
    subject: 'Accounting',
    icon: Calculator,
    question: 'Assets = Liabilities + ___. Anong kulang?',
    answer: 'Equity',
    reason: 'Ito yung natitira sa owner pag binawas mo na ang utang.',
  },
  {
    subject: 'Psychology',
    icon: Brain,
    question: 'Sa hierarchy of needs ni Maslow, ano yung inuuna natin?',
    answer: 'Physiological needs',
    reason: 'Pagkain, tubig at tulog muna bago yung iba.',
  },
];
const MIDDLE = Math.floor(SAMPLES.length / 2);
const CARDS_BEFORE_THE_INVITATION = SAMPLES.slice(0, MIDDLE);
const CARDS_AFTER_THE_INVITATION = SAMPLES.slice(MIDDLE);
const CARD_COUNT = SAMPLES.length + 1;

export function SampleCards() {
  const { listRef, current, bringIn, moveBy } = useCardWheel(MIDDLE);

  function bringInKeyboardFocus({ target }: FocusEvent<HTMLElement>) {
    if (target.matches(':focus-visible')) bringIn(target);
  }

  return (
    <div className="landing-cards">
      <ul
        ref={listRef}
        aria-label="Sample questions. Turn a card to check your answer."
        className="landing-cards-list"
        onFocus={bringInKeyboardFocus}
      >
        <SampleItems samples={CARDS_BEFORE_THE_INVITATION} bringIn={bringIn} />
        <li className="landing-card">
          <HowItWorksCard bringIn={bringIn} />
        </li>
        <SampleItems samples={CARDS_AFTER_THE_INVITATION} bringIn={bringIn} />
      </ul>
      <div className="landing-cards-controls">
        <IconButton label="Previous card" className={glassIconButton} onClick={() => moveBy(-1)}>
          <ChevronLeft aria-hidden="true" size={20} />
        </IconButton>
        <div aria-hidden="true" className="landing-cards-dots">
          {Array.from({ length: CARD_COUNT }, (_, index) => (
            <span key={index} data-current={index === current || undefined} />
          ))}
        </div>
        <IconButton label="Next card" className={glassIconButton} onClick={() => moveBy(1)}>
          <ChevronRight aria-hidden="true" size={20} />
        </IconButton>
      </div>
    </div>
  );
}

type BringIn = (card: HTMLElement) => boolean;

function SampleItems({ samples, bringIn }: Readonly<{ samples: readonly Sample[]; bringIn: BringIn }>) {
  return samples.map((sample) => (
    <li key={sample.subject} className="landing-card">
      <SampleCard sample={sample} bringIn={bringIn} />
    </li>
  ));
}

type SampleCardProps = { sample: Sample; bringIn: BringIn };

const SampleCard = memo(function SampleCard({ sample, bringIn }: Readonly<SampleCardProps>) {
  const [turns, setTurns] = useState(0);
  const questionRef = useRef<HTMLButtonElement>(null);
  const answerRef = useRef<HTMLButtonElement>(null);
  const showingAnswer = turns % 2 === 1;

  function turn(event: MouseEvent<HTMLButtonElement>) {
    const pressedWithPointer = event.detail > 0;
    const wasCutOff = bringIn(event.currentTarget);
    if (wasCutOff && pressedWithPointer) return;
    flushSync(() => setTurns((count) => count + 1));
    (showingAnswer ? questionRef : answerRef).current?.focus({ preventScroll: true });
  }

  return (
    <div className="landing-card-turn" data-side={showingAnswer ? 'answer' : 'question'}>
      <span aria-hidden="true" className="landing-card-glow rounded-card" />
      <CardFace
        ref={questionRef}
        sample={sample}
        hidden={showingAnswer}
        onClick={turn}
        action="Show answer"
        actionIcon={RotateCw}
      >
        <span className="landing-card-question">{sample.question}</span>
      </CardFace>
      <CardFace
        ref={answerRef}
        sample={sample}
        className="landing-card-answer-face"
        hidden={!showingAnswer}
        onClick={turn}
        action="Back to question"
        actionIcon={Undo2}
      >
        <span className="landing-card-explanation">
          <span className="landing-card-answer">{sample.answer}</span>
          <span className="landing-card-reason">{sample.reason}</span>
        </span>
      </CardFace>
      {turns > 0 && <span key={turns} aria-hidden="true" className="landing-card-shade" />}
    </div>
  );
});

type CardFaceProps = {
  ref: Ref<HTMLButtonElement>;
  sample: Sample;
  className?: string;
  hidden: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  action: string;
  actionIcon: LucideIcon;
  children: ReactNode;
};

function CardFace({
  ref,
  sample: { subject, icon: SubjectIcon },
  className = '',
  hidden,
  onClick,
  action,
  actionIcon: ActionIcon,
  children,
}: Readonly<CardFaceProps>) {
  return (
    <button
      ref={ref}
      type="button"
      inert={hidden}
      onClick={onClick}
      className={`pressable pearl-tile landing-card-face rounded-card ${className}`}
    >
      <span aria-hidden="true" className="landing-card-tone" />
      <span className="landing-card-text">
        <span className="landing-card-subject status-label">
          <SubjectIcon aria-hidden="true" size={16} className="shrink-0" />
          {subject}
        </span>
        {children}
        <span className="landing-card-action">
          {action}
          <ActionIcon aria-hidden="true" size={20} className="shrink-0" />
        </span>
      </span>
    </button>
  );
}
