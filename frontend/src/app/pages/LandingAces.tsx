import './landing-plates.css';
import { Brain, Calendar, CalendarCheck, Drama, MoonStar, Zap, type LucideIcon } from 'lucide-react';
import { useId, type ComponentType, type CSSProperties } from 'react';

type Plate = 'gold' | 'diamond' | 'rainbow';
type StudyStep = { title: string; description: string; icon: LucideIcon; plate: Plate };
type SampleTopic = { name: string; aces: number; cards: number; plate: Plate; picture: ComponentType };

const STUDY_STEPS: StudyStep[] = [
  { title: 'Answer from memory.', description: 'Then flip the card to check.', icon: Brain, plate: 'gold' },
  {
    title: 'See what’s due today.',
    description: 'Revue brings each card back on time.',
    icon: CalendarCheck,
    plate: 'diamond',
  },
];

const SAMPLE_EXAM = 'Psychology midterm';
const SAMPLE_TOPICS: SampleTopic[] = [
  { name: 'Emotions', aces: 16, cards: 32, plate: 'gold', picture: MasksPicture },
  { name: 'Stress', aces: 14, cards: 18, plate: 'diamond', picture: LightningPicture },
  { name: 'Sleep', aces: 10, cards: 10, plate: 'rainbow', picture: SpectrumMoonPicture },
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
          <div className="landing-goal-heading">
            <h2>Walk into class holding Aces.</h2>
            <p>
              <span>
                <Calendar aria-hidden="true" />
                {SAMPLE_EXAM}
              </span>{' '}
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

function Topic({ topic: { name, aces, cards, plate, picture: Picture } }: Readonly<{ topic: SampleTopic }>) {
  const share: CSSProperties & { '--topic-share': string } = { '--topic-share': `${(100 * aces) / cards}%` };
  return (
    <li data-plate={plate}>
      <Picture />
      <b>{name}</b>
      <p>
        <strong>{aces}</strong> of {cards}
      </p>
      <span aria-hidden="true" className="landing-topic-bar" style={share} />
    </li>
  );
}

function MasksPicture() {
  return <Drama aria-hidden="true" className="landing-topic-picture" />;
}

function LightningPicture() {
  return <Zap aria-hidden="true" className="landing-topic-picture" fill="currentColor" fillOpacity={0.3} />;
}

function SpectrumMoonPicture() {
  const id = useId();
  const spectrum = `url(#${id})`;
  return (
    <MoonStar aria-hidden="true" className="landing-topic-picture" stroke={spectrum} fill={spectrum} fillOpacity={0.28}>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="22" y2="21">
        <stop stopColor="var(--spectrum-cyan)" />
        <stop offset=".3" stopColor="var(--spectrum-violet)" />
        <stop offset=".55" stopColor="var(--spectrum-pink)" />
        <stop offset=".78" stopColor="var(--spectrum-amber)" />
        <stop offset="1" stopColor="var(--spectrum-green)" />
      </linearGradient>
    </MoonStar>
  );
}
