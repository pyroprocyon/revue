import './landing-plates.css';
import { Brain, CalendarCheck, type LucideIcon } from 'lucide-react';
import { useId, type CSSProperties } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD, HEART_VIEW_BOX } from '../../shared/ui/heartShape';

type Plate = 'gold' | 'diamond' | 'rainbow';
type StudyStep = { title: string; description: string; icon: LucideIcon; plate: Plate };
type SampleTopic = { name: string; aces: number; cards: number; plate: Plate };

const STUDY_STEPS: StudyStep[] = [
  { title: 'Answer from memory.', description: 'Then flip the card to check.', icon: Brain, plate: 'gold' },
  {
    title: 'See what’s due today.',
    description: 'Revue brings each card back on time.',
    icon: CalendarCheck,
    plate: 'diamond',
  },
];

const SAMPLE_EXAM = 'Music Theory midterm';
const SAMPLE_TOPICS: SampleTopic[] = [
  { name: 'Chords', aces: 16, cards: 32, plate: 'gold' },
  { name: 'Rhythm', aces: 14, cards: 18, plate: 'diamond' },
  { name: 'Scales', aces: 10, cards: 10, plate: 'rainbow' },
];
const SAMPLE_ACES = SAMPLE_TOPICS.reduce((total, { aces }) => total + aces, 0);
const SAMPLE_CARDS = SAMPLE_TOPICS.reduce((total, { cards }) => total + cards, 0);

export function LandingAces() {
  return (
    <section aria-label="Study with Revue" className="landing-aces">
      <div className="landing-aces-row">
        <ul className="landing-steps">
          {STUDY_STEPS.map(({ title, description, icon: Icon, plate }) => (
            <li key={title} data-plate={plate}>
              <PlateHeart />
              <span aria-hidden="true" className="landing-step-icon">
                <Icon size={24} />
              </span>
              <div>
                <p className="landing-step-title">{title}</p>
                <p className="landing-step-description">{description}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="landing-goal" data-plate="rainbow">
          <SpectrumHeart />
          <div className="landing-goal-heading">
            <h2>Walk into class holding Aces.</h2>
            <p>
              <span>{SAMPLE_EXAM}</span>{' '}
              <span>
                {SAMPLE_ACES} of {SAMPLE_CARDS} are Aces
              </span>
            </p>
          </div>
          <ul className="landing-topics">
            {SAMPLE_TOPICS.map((topic) => (
              <Topic key={topic.name} topic={topic} />
            ))}
          </ul>
        </div>
      </div>
      <p className="landing-ace-note">
        <span aria-hidden="true" className="landing-ace-note-card" data-plate="rainbow" />
        <b>Ace:</b> a card likely to stick for a month or more.
      </p>
    </section>
  );
}

function Topic({ topic: { name, aces, cards, plate } }: Readonly<{ topic: SampleTopic }>) {
  const full = aces === cards;
  const share: CSSProperties & { '--topic-share': string } = { '--topic-share': `${(100 * aces) / cards}%` };
  return (
    <li data-plate={plate}>
      {!full && <PlateHeart />}
      <b>{name}</b>
      {full && (
        <span className="landing-topic-seal">
          <SpectrumLineHeart />
        </span>
      )}
      <p>
        <strong>{aces}</strong> of {cards}
      </p>
      <span aria-hidden="true" className="landing-topic-bar" style={share} />
    </li>
  );
}

function PlateHeart() {
  return (
    <svg aria-hidden="true" viewBox={HEART_VIEW_BOX} className="landing-plate-heart" fill="currentColor">
      <path {...HEART_BACK_CARD} opacity=".72" />
      <path {...HEART_FRONT_CARD} />
    </svg>
  );
}

function SpectrumHeart() {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox={HEART_VIEW_BOX} className="landing-goal-heart" fill={`url(#${id})`}>
      <linearGradient id={id} x2="1" y2="1">
        <SpectrumStops />
      </linearGradient>
      <path {...HEART_BACK_CARD} opacity=".72" />
      <path {...HEART_FRONT_CARD} />
    </svg>
  );
}

function SpectrumLineHeart() {
  const id = useId();
  const line = { stroke: `url(#${id}-line)`, strokeWidth: 1.1, fill: `url(#${id}-line)`, fillOpacity: 0.3 };
  return (
    <svg aria-hidden="true" viewBox="3.6 6 28.8 23.8">
      <linearGradient id={`${id}-line`} gradientUnits="userSpaceOnUse" x1="5" y1="8" x2="30" y2="28">
        <SpectrumStops />
      </linearGradient>
      <mask id={`${id}-behind`} maskUnits="userSpaceOnUse" x="0" y="0" width="40" height="40">
        <rect width="40" height="40" fill="var(--plate-ink)" />
        <path {...HEART_FRONT_CARD} />
      </mask>
      <g mask={`url(#${id}-behind)`}>
        <path {...HEART_BACK_CARD} {...line} />
      </g>
      <path {...HEART_FRONT_CARD} {...line} />
    </svg>
  );
}

function SpectrumStops() {
  return (
    <>
      <stop stopColor="var(--spectrum-cyan)" />
      <stop offset=".3" stopColor="var(--spectrum-violet)" />
      <stop offset=".55" stopColor="var(--spectrum-pink)" />
      <stop offset=".78" stopColor="var(--spectrum-amber)" />
      <stop offset="1" stopColor="var(--spectrum-green)" />
    </>
  );
}
