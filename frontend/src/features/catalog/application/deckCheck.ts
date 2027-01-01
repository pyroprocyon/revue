import type { ReportReason } from './sharedDeck';

/** A shared deck as the maintainer checks it from an email's link. */
export type CheckedDeck = {
  title: string;
  sharer: string;
  link: 'ON' | 'OFF' | 'PAUSED' | 'KEPT_OFF';
  /** These same cards were checked and left on, and nothing asks for another check since. */
  leftOn: boolean;
  savedBy: number;
  reports: Partial<Record<ReportReason, number>>;
  changedAfterReports: boolean;
  /** Keeping this deck off also stops its sender from turning on links. */
  endsSharing: boolean;
  source: { title: string; sharer: string } | null;
  /** Names these exact cards, so a button can't decide about others. */
  version: string;
  cards: { question: string; answer: string; explanation: string | null; memoryHook: string | null }[];
};

export interface DeckChecks {
  /** Null when the link ended or its deck was deleted. */
  read: (secret: string) => Promise<CheckedDeck | null>;
  /** Saves nothing and answers 'changed' when the deck is no longer the version on screen. */
  decide: (secret: string, version: string, on: boolean) => Promise<CheckedDeck | 'changed' | null>;
}
