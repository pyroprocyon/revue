/** Their colors are in ace-finishes.css. */
export function JokerFace() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="ace-character">
      <path
        d="M50 40C44 14 22 8 9 24c-6 8-6 18-3 25 5-9 14-11 21-6 6 4 8 10 9 17Z"
        fill="var(--ace-character-indigo)"
      />
      <path d="M50 40c6-26 28-32 41-16 6 8 6 18 3 25-5-9-14-11-21-6-6 4-8 10-9 17Z" fill="var(--ace-character-coral)" />
      <path d="M50 12c9 10 14 24 12 40H38c-2-16 3-30 12-40Z" fill="var(--ace-character-violet)" />
      <g fill="var(--ace-character-gold)">
        <circle cx="6" cy="51" r="5.5" />
        <circle cx="94" cy="51" r="5.5" />
        <circle cx="50" cy="10" r="5.5" />
      </g>
      <path d="M28 52c0-3 10-6 22-6s22 3 22 6v12c0 16-10 26-22 26S28 80 28 64Z" fill="var(--ace-character-cream)" />
      <path d="M27 53c6-6 40-6 46 0l-2 6c-8-4-34-4-42 0Z" fill="var(--ace-character-ink)" />
      <g fill="none" stroke="var(--ace-character-ink)" strokeWidth="3.2" strokeLinecap="round">
        <path d="M36 67c2-3 7-3 9 0" />
        <path d="M39 77c7 8 17 7 23-2" />
        <path d="m57 59 8-2" />
      </g>
      <circle cx="60" cy="67" r="3" fill="var(--ace-character-ink)" />
      <g fill="var(--ace-character-coral)" opacity=".55">
        <circle cx="35" cy="74" r="3.5" />
        <circle cx="66" cy="74" r="3.5" />
      </g>
    </svg>
  );
}

export function QueenFace() {
  return (
    <svg viewBox="5 -2 90 99" aria-hidden="true" className="ace-character">
      <path
        d="M50 97C22 80 5 64 5 43c0-16 11-25 23-25 10 0 18 3 22 8 4-5 12-8 22-8 12 0 23 9 23 25 0 21-17 37-45 54Z"
        fill="var(--ace-character-indigo)"
      />
      <path
        d="M14 46c0-10 5-17 13-19m59 19c0-10-5-17-13-19"
        fill="none"
        stroke="var(--ace-character-periwinkle)"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <path d="M29 48c0-9 10-13 21-13s21 4 21 13v10c0 14-10 23-21 23S29 72 29 58Z" fill="var(--ace-character-skin)" />
      <path
        d="M28 52c1-13 11-18 22-12 11-6 21-1 22 12-8-1-17-3-22-9-5 6-14 8-22 9Z"
        fill="var(--ace-character-indigo)"
      />
      <path d="M29 29 25 5l14 10L50 1l11 14L75 5l-4 24c-13-4-29-4-42 0Z" fill="var(--ace-character-gold)" />
      <g fill="none" stroke="var(--ace-character-ink)" strokeWidth="3" strokeLinecap="round">
        <path d="M35 60c2 3 7 3 9 0m12 0c2 3 7 3 9 0" />
        <path d="m56 52 8-2" />
      </g>
      <g fill="var(--ace-character-coral)">
        <path d="M50 25c-5-3.6-7-6-7-8.7 0-3.8 5-4.8 7-1.3 2-3.5 7-2.5 7 1.3 0 2.7-2 5.1-7 8.7Z" />
        <path d="M50 77c-5-2.8-7-4.6-7-6.6 0-2.6 4.6-3 7-.8 2.4-2.2 7-1.8 7 .8 0 2-2 3.8-7 6.6Z" />
      </g>
      <g fill="var(--ace-character-coral)" opacity=".5">
        <circle cx="35" cy="68" r="3.6" />
        <circle cx="65" cy="68" r="3.6" />
      </g>
    </svg>
  );
}
