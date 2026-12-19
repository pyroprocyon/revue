import { useId } from 'react';

/** Inline so a newly mounted header never waits for image loading or decoding. */
export function BrandMark({ className = 'size-8' }: Readonly<{ className?: string }>) {
  const id = useId();
  const coral = `${id}-coral`;
  const indigo = `${id}-indigo`;
  // BrandMark.test.tsx keeps this artwork in sync with public/favicon.svg. The header crops its empty margin.
  return (
    <svg aria-hidden="true" focusable="false" width={32} height={32} viewBox="4 4 28 28" className={className}>
      <defs>
        <linearGradient id={coral} gradientUnits="userSpaceOnUse" x1="18.42" y1="19.36" x2="29.23" y2="11.79">
          <stop offset="0" className="[stop-color:var(--logo-coral-start)]" />
          <stop offset="1" className="[stop-color:var(--logo-coral-end)]" />
        </linearGradient>
        <linearGradient id={indigo} gradientUnits="userSpaceOnUse" x1="9.4" y1="9.16" x2="19.59" y2="23.72">
          <stop offset="0" className="[stop-color:var(--logo-indigo-start)]" />
          <stop offset="1" className="[stop-color:var(--logo-indigo-end)]" />
        </linearGradient>
      </defs>
      <path
        d="M 22.1749 6.9185 C 23.044622 6.9185 25.1349 6.9185 26.5549 8.3385 C 27.9749 9.7585 27.9749 11.848778 27.9749 12.7185 L 27.9749 23.1185 C 27.9749 23.988222 27.9749 26.0785 26.5549 27.4985 C 25.1349 28.9185 23.044622 28.9185 22.1749 28.9185 L 18.7749 28.9185 C 17.905178 28.9185 15.8149 28.9185 14.3949 27.4985 C 12.9749 26.0785 12.9749 23.988222 12.9749 23.1185 L 12.9749 12.7185 C 12.9749 11.848778 12.9749 9.7585 14.3949 8.3385 C 15.8149 6.9185 17.905178 6.9185 18.7749 6.9185 Z"
        fill={`url(#${coral})`}
        transform="rotate(45 20.4749 17.9185)"
      />
      <path
        d="M 17.2251 6.9185 C 18.094822 6.9185 20.1851 6.9185 21.6051 8.3385 C 23.0251 9.7585 23.0251 11.848778 23.0251 12.7185 L 23.0251 23.1185 C 23.0251 23.988222 23.0251 26.0785 21.6051 27.4985 C 20.1851 28.9185 18.094822 28.9185 17.2251 28.9185 L 13.8251 28.9185 C 12.955378 28.9185 10.8651 28.9185 9.4451 27.4985 C 8.0251 26.0785 8.0251 23.988222 8.0251 23.1185 L 8.0251 12.7185 C 8.0251 11.848778 8.0251 9.7585 9.4451 8.3385 C 10.8651 6.9185 12.955378 6.9185 13.8251 6.9185 Z"
        fill={`url(#${indigo})`}
        transform="rotate(-45 15.5251 17.9185)"
      />
    </svg>
  );
}
