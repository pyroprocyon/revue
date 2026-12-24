import { useEffect, useState, type ReactNode } from 'react';
import type { AccountGateway, AccountProfile } from '../application/account';
import {
  CLOSED_SHEET,
  signupCheckFlow,
  SignupCheckMissingError,
  type SignupCheckFlow,
  type SignupCheckSheet as Sheet,
} from '../application/signupCheck';
import { useAccountGateway } from './AccountProvider';
import type { SignupCheckSheet } from './SignupCheckSheet';

const FULL_BOX_WIDTH = 300;

export type SignupCheck = Pick<SignupCheckFlow, 'start' | 'edited'> & {
  send: (opener: HTMLElement | null, request: Parameters<SignupCheckFlow['send']>[0]) => Promise<AccountProfile | null>;
  renderSheet: (form: { busy: boolean; formId: string }) => ReactNode;
};

const LONGEST_DOWNLOAD_MS = 15_000;

type SheetComponent = typeof SignupCheckSheet;
type SheetState = {
  setSheet: (sheet: Sheet) => void;
  setSheetComponent: (component: () => SheetComponent) => void;
  setCompactBox: (compact: boolean) => void;
};

function checkInSheet(gateway: AccountGateway, { setSheet, setSheetComponent, setCompactBox }: SheetState) {
  let place: HTMLElement | null = null;
  let opener: HTMLElement | null = null;
  let sheetAdded: Promise<void> | null = null;
  let placeDrawn = () => {};

  // Most of the sheet's code is for dragging it, so a phone on slow data downloads it only while the check is on.
  function addSheetOnce() {
    sheetAdded ??= import('./SignupCheckSheet').then(
      ({ SignupCheckSheet }) =>
        new Promise((resolve) => {
          placeDrawn = resolve;
          setSheetComponent(() => SignupCheckSheet);
        }),
      () => {
        sheetAdded = null;
        throw new SignupCheckMissingError();
      },
    );
    return withinTimeLimit(sheetAdded);
  }

  const flow = signupCheckFlow({
    async askForKey(again) {
      const key = await gateway.signupCheckKey(again);
      if (key !== null) await addSheetOnce();
      return key;
    },
    startWidget(key, onChange) {
      if (!place) throw new Error('Create account is no longer open');
      const compact = sheetIsTooNarrow(place);
      setCompactBox(compact);
      return gateway.startSignupCheck(key, { place, size: compact ? 'compact' : 'flexible', onChange });
    },
    showSheet: setSheet,
  });
  const placeBox = (element: HTMLElement | null) => {
    place = element;
    if (element) placeDrawn();
  };
  const send: SignupCheck['send'] = (button, request) => {
    opener = button;
    return flow.send(request);
  };
  const focusOpener = () => opener?.focus({ preventScroll: true });
  return { ...flow, send, placeBox, focusOpener };
}

/** A stalled download must not leave the button waiting. It goes on, so a later press can still use it. */
function withinTimeLimit(download: Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new SignupCheckMissingError()), LONGEST_DOWNLOAD_MS);
    download.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function sheetIsTooNarrow(place: HTMLElement) {
  const sheet = place.closest('dialog');
  const padding = sheet ? Number.parseFloat(getComputedStyle(sheet).paddingInlineStart) || 0 : 0;
  return window.innerWidth - 2 * padding < FULL_BOX_WIDTH;
}

export function useSignupCheck(): SignupCheck {
  const gateway = useAccountGateway();
  const [sheet, setSheet] = useState(CLOSED_SHEET);
  const [SheetComponent, setSheetComponent] = useState<SheetComponent | null>(null);
  const [compactBox, setCompactBox] = useState(false);
  const [{ start, send, edited, closeSheet, stop, placeBox, focusOpener }] = useState(() =>
    checkInSheet(gateway, { setSheet, setSheetComponent, setCompactBox }),
  );
  useEffect(() => stop, [stop]);

  return {
    start,
    send,
    edited,
    renderSheet: (form) =>
      SheetComponent && (
        <SheetComponent
          {...form}
          sheet={sheet}
          boxRef={placeBox}
          compactBox={compactBox}
          focusOpener={focusOpener}
          onClose={closeSheet}
        />
      ),
  };
}
