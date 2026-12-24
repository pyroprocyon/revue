/** Their colors are in ace-finishes.css. */
export function JokerFace() {
  return (
    <svg viewBox="-4 0 108 98" aria-hidden="true" className="ace-character">
      <g stroke="var(--ace-character-outline)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M50 40C44 14 22 8 9 24c-6 8-6 18-3 25 5-9 14-11 21-6 6 4 8 10 9 17Z"
          fill="var(--ace-character-indigo)"
        />
        <path
          d="M50 40c6-26 28-32 41-16 6 8 6 18 3 25-5-9-14-11-21-6-6 4-8 10-9 17Z"
          fill="var(--ace-character-coral)"
        />
        <path d="M50 12c9 10 14 24 12 40H38c-2-16 3-30 12-40Z" fill="var(--ace-character-violet)" />
        <path d="M28 52c0-3 10-6 22-6s22 3 22 6v12c0 16-10 28-22 28S28 80 28 64Z" fill="var(--ace-character-cream)" />
        <path d="M26 54c7-7 41-7 48 0l-2 7c-8-5-36-5-44 0Z" fill="var(--ace-character-gold)" strokeWidth="3.6" />
        <g fill="var(--ace-character-gold)" strokeWidth="3.4">
          <circle cx="6" cy="51" r="5.5" />
          <circle cx="94" cy="51" r="5.5" />
          <circle cx="50" cy="10" r="5.5" />
        </g>
        <path d="M35 71c2-5 9-5 11 0" fill="none" strokeWidth="3" />
        <path d="M41 78c5 3 13 3 18 0 0 7-4 10-9 10s-9-3-9-10Z" fill="var(--ace-character-mouth)" strokeWidth="2.8" />
      </g>
      <ellipse cx="61" cy="69" rx="4.6" ry="5.2" fill="var(--ace-character-eye)" />
      <circle cx="62.5" cy="67.1" r="1.7" fill="var(--ace-character-eye-light)" />
      <g fill="var(--ace-character-blush)" opacity=".6">
        <ellipse cx="34" cy="77" rx="4.6" ry="3" />
        <ellipse cx="67" cy="77" rx="4.6" ry="3" />
      </g>
    </svg>
  );
}

export function QueenFace() {
  return (
    <svg viewBox="0 -5 100 106" aria-hidden="true" className="ace-character">
      <g stroke="var(--ace-character-outline)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M50 97C22 80 5 64 5 43c0-16 11-25 23-25 10 0 18 3 22 8 4-5 12-8 22-8 12 0 23 9 23 25 0 21-17 37-45 54Z"
          fill="var(--ace-character-indigo)"
        />
        <path
          d="M14 46c0-10 5-17 13-19m59 19c0-10-5-17-13-19"
          fill="none"
          stroke="var(--ace-character-periwinkle)"
          strokeWidth="3.4"
        />
        <path
          d="M28 48c0-9 10-13 22-13s22 4 22 13v10c0 14-10 24-22 24S28 72 28 58Z"
          fill="var(--ace-character-skin)"
          strokeWidth="3.6"
        />
        <path
          d="M28 53c1-14 11-19 22-13 11-6 21-1 22 13-8-1-17-3-22-9-5 6-14 8-22 9Z"
          fill="var(--ace-character-indigo)"
          strokeWidth="3"
        />
        <path d="M29 29 25 5l14 10L50 1l11 14L75 5l-4 24c-13-4-29-4-42 0Z" fill="var(--ace-character-gold)" />
        <path
          d="M0 11C-9 5-12 1-12-4c0-7 8-8 12-2 4-6 12-5 12 2 0 5-3 9-12 15Z"
          transform="translate(50 20) scale(.42)"
          fill="var(--ace-character-coral)"
          strokeWidth="5.7"
        />
        <path d="M35 60c2 4 8 4 10 0m10 0c2 4 8 4 10 0" fill="none" strokeWidth="3" />
        <path d="M45 70c2 3 8 3 10 0" fill="none" strokeWidth="2.8" />
      </g>
      <g fill="var(--ace-character-blush)" opacity=".6">
        <ellipse cx="35" cy="68" rx="4.6" ry="3" />
        <ellipse cx="65" cy="68" rx="4.6" ry="3" />
      </g>
    </svg>
  );
}
