import type { DayHour, Horizon } from './dayCardScene';

const OUTLINES: Record<Horizon, string> = {
  hills: 'M0 131 Q34 119 68 129 T125 125 V175 H0Z',
  sea: 'M0 128 H125 V175 H0Z',
  mayon: 'M0 131 Q34 124 74 132 C92 124 101 110 105 99 H111 C114 108 120 116 130 122 V175 H0Z',
  'chocolate-hills':
    'M0 122 Q8 108 17 122 L19 126 Q28 114 37 128 Q46 122 54 130 Q63 122 72 130 Q80 121 88 128 Q97 112 107 125 Q115 108 127 118 V175 H0Z',
  palms: 'M0 128 Q40 124 72 131 T125 129 V175 H0Z',
  city: 'M0 114 H9 V106 H18 V118 H26 V112 H33 V126 H46 V130 H78 V126 H92 V116 H99 V102 H108 V110 H116 V120 H125 V175 H0Z',
  mountains: 'M0 118 L12 103 24 119 32 113 47 131 60 126 74 132 92 114 99 120 112 101 125 116 V175 H0Z',
};

/** One flat shape, kept low in the middle so it never covers the number. */
export function DayCardHorizon({ horizon, light }: Readonly<{ horizon: Horizon; light: DayHour['light'] }>) {
  return (
    <>
      <path d={OUTLINES[horizon]} fill="var(--day-hill)" />
      {horizon === 'sea' && <Sailboat />}
      {horizon === 'palms' && <Palms />}
      {horizon === 'city' && light === 'moon' && <LitWindows />}
    </>
  );
}

const WAVES = [
  { x: 42.5, y: 131.5, width: 40 },
  { x: 49.5, y: 135, width: 26 },
  { x: 45.5, y: 138.5, width: 34 },
];

function Sailboat() {
  return (
    <>
      <g className="day-card-glints">
        {WAVES.map((wave) => (
          <rect key={wave.y} {...wave} height="1.5" rx=".75" fill="var(--day-light)" opacity=".75" />
        ))}
      </g>
      <path
        d="M102.4 125.5V104.5H103.6V105.5Q113 113.5 113 124H103.6V125.5H118Q115 130.5 110 130.5H99Q94 130.5 91 125.5Z M101.2 108.5V124H94.5Q94.5 115.5 101.2 108.5Z"
        fill="var(--day-ground)"
      />
    </>
  );
}

const PALMS = ['translate(14 131) scale(.72)', 'translate(24 132) scale(-.5 .5)', 'translate(113 134) scale(-.62 .62)'];
const PALM_LEAF_TURNS = [-150, -115, -70, -25, 15];

function Palms() {
  return PALMS.map((place) => (
    <g key={place} transform={place} fill="var(--day-hill)">
      <path d="M-1.5 0C0 -14 2 -24 7 -34l2.4 .8C5 -23 3 -12 2.5 0Z" />
      {PALM_LEAF_TURNS.map((turn) => (
        <path key={turn} transform={`translate(8 -34) rotate(${turn})`} d="M0 0C7 -5.5 16 -4 21 3 14 .5 7 .5 0 2Z" />
      ))}
    </g>
  ));
}

const WINDOWS = [
  [5.2, 118],
  [12, 110],
  [12, 116],
  [28.5, 117],
  [94.5, 120],
  [102, 107],
  [102, 113],
  [111, 115],
  [117.4, 125],
];

function LitWindows() {
  return WINDOWS.map(([x, y]) => (
    <rect key={`${x} ${y}`} x={x} y={y} width="2.6" height="3" rx=".4" fill="var(--day-light)" />
  ));
}
