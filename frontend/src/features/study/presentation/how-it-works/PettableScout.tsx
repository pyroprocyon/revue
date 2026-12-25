import { useState } from 'react';
import { HeartMark } from '../RevueHeart';
import { ScoutFace } from './ScoutFace';
import { variables } from './StoryParts';

const HEARTS = 8;

/** Petting Scout is only for fun, so nothing on the page asks for it. */
export function PettableScout() {
  const [pets, setPets] = useState(0);
  return (
    <>
      <button
        type="button"
        aria-label="Pet Scout"
        className="story-cast-art story-scout"
        data-petted={pets > 0 || undefined}
        onClick={() => setPets(pets + 1)}
      >
        <span className="story-scout-hideout">
          <ScoutFace />
        </span>
        <Hearts key={pets} />
      </button>
      <output className="sr-only">{pets > 0 && 'Scout is happy.'}</output>
    </>
  );
}

function Hearts() {
  return Array.from({ length: HEARTS }, (_, heart) => (
    <span
      key={heart}
      aria-hidden="true"
      className="story-love"
      style={variables({
        '--order': (heart * 5) % HEARTS,
        '--fly-x': `${(heart - 3.5) * 0.9}rem`,
        '--fly-y': `${-3 - ((heart * 3) % 4) * 0.8}rem`,
        '--fly-size': 0.5 + ((heart * 3) % 5) * 0.12,
        '--fly-color': `var(--love-${(heart % 3) + 1})`,
      })}
    >
      <HeartMark className="block" />
    </span>
  ));
}
