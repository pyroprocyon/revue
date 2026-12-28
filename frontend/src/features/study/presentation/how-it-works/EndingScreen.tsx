import type { ReactNode } from 'react';
import { JokerFace } from '../AceCharacters';
import { RemiFace } from '../RemiFace';
import { PettableScout } from './PettableScout';
import { StoryWords } from './StoryParts';

const HOW_TO_CATCH_A_JOKER = 'Miss a question, get it right another day, and you catch him.';
const JUST_CAUGHT = 'You just caught him. You missed a question, then got it right another day.';

/** `text` and `link` are for a guest or a signed-in learner. */
export type StoryEnding = Readonly<{ text: string; link: ReactNode }>;

type EndingScreenProps = Readonly<{
  ending: StoryEnding;
  /** The visitor missed the question, then knew it on a later day, which is what a Joker is. */
  caughtJoker: boolean;
}>;

export function EndingScreen({ ending, caughtJoker }: EndingScreenProps) {
  return (
    <>
      <div className="story-stage">
        <ul id="story-cast" className="story-cast">
          <li data-character="jinx">
            <Backdrop />
            <span className="story-cast-art story-joker">
              {caughtJoker && <span className="story-ring" />}
              <JokerFace />
            </span>
            <div>
              <h2>Jinx the Joker</h2>
              <p>{caughtJoker ? JUST_CAUGHT : HOW_TO_CATCH_A_JOKER}</p>
            </div>
          </li>
          <li data-character="remi">
            <Backdrop />
            <span className="story-cast-art story-remi">
              <RemiFace />
            </span>
            <div>
              <h2>Remi</h2>
              <p>Keeps the card you remember longest.</p>
            </div>
          </li>
          <li data-character="scout">
            <Backdrop />
            <PettableScout />
            <div>
              <h2>Scout</h2>
              <p>Finds what you might forget before an exam.</p>
              <p className="story-soon">
                Coming soon with{' '}
                <span className="whitespace-nowrap">
                  <PlusBadge />,
                </span>{' '}
                a paid plan
              </p>
            </div>
          </li>
        </ul>
      </div>
      <div className="story-say">
        <StoryWords title="Your turn." text={ending.text} describedBy="story-cast" />
      </div>
      <div className="story-actions">{ending.link}</div>
    </>
  );
}

function Backdrop() {
  return <span aria-hidden="true" className="story-cast-backdrop" />;
}

function PlusBadge() {
  return (
    <strong className="story-plus">
      <span aria-hidden="true" className="story-plus-edge" />
      <span>Plus</span>
    </strong>
  );
}
