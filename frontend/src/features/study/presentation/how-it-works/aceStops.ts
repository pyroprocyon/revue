/** The milestones on Wins before the Queen and the King, each with its title in the story. */
export const ACE_STOPS = [
  { aces: 1, title: 'Collect more Aces.' },
  { aces: 25, title: 'They get brighter.' },
  { aces: 100, title: 'A hundred. New color.' },
  { aces: 500, title: 'Now it’s getting rare.' },
  { aces: 1000, title: 'A thousand Aces.' },
  { aces: 2500, title: 'Two more to go.' },
] as const;

export const LAST_STOP = ACE_STOPS.length - 1;
