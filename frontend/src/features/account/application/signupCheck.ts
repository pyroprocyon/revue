import type { AccountProfile } from './account';

const LONGEST_WAIT_MS = 15_000;

/** The server created nothing, so the same entries can be sent again with a new token. */
export class SignupCheckError extends Error {
  constructor(
    readonly outcome: 'refused' | 'expired' | 'unavailable',
    message?: string,
  ) {
    super(message);
  }
}

/** The page couldn't download its own part of the check, so it can't open the sheet that explains problems. */
export class SignupCheckMissingError extends Error {
  constructor() {
    super(
      'The security check didn’t load. Check your connection and try again. If that doesn’t help, reload this page.',
    );
  }
}

export type SignupCheckStatus = 'working' | 'needs-tap' | 'passed' | 'failed' | 'unsupported';

export interface SignupCheckWidget {
  status: () => SignupCheckStatus;
  /** A token the server can still accept. Without one, the check is already getting the next. */
  freshToken: () => string | null;
  /** Gets a new token, because the server may have used up this one. */
  discardToken: () => void;
  remove: () => void;
}

export type SignupCheckBox = { place: HTMLElement; size: 'flexible' | 'compact'; onChange: () => void };

export type SignupCheckTrouble = 'slow' | 'blocked' | 'ready' | 'refused' | 'unavailable' | 'unsupported';
export type SignupCheckSheet = Readonly<{
  content: 'box' | SignupCheckTrouble;
  open: boolean;
  /** Counts the presses, so the answer to a new press can take the focus even when its words are the same. */
  press: number;
}>;

export const CLOSED_SHEET: SignupCheckSheet = { content: 'box', open: false, press: 0 };

type FlowParts = {
  /** Null while the check is off. Asking again drops the answer this page already has. */
  askForKey: (again: boolean) => Promise<string | null>;
  startWidget: (key: string, onChange: () => void) => SignupCheckWidget;
  showSheet: (sheet: SignupCheckSheet) => void;
};

type Press = { edited: boolean; closed: boolean };
type Wait = { finish: (token: string | null) => void; startTimer: () => void; stopTimer: () => void };

function troubleAfter({ outcome }: SignupCheckError): SignupCheckTrouble {
  return outcome === 'unavailable' ? 'unavailable' : 'refused';
}

function newTokenCanPass({ outcome }: SignupCheckError, token: string | undefined) {
  const pageMissedTheSwitch = outcome === 'refused' && token === undefined;
  return outcome === 'expired' || pageMissedTheSwitch;
}

/** Gets a token for each press of Create account, and tells the student only when they must do something. */
export function signupCheckFlow({ askForKey, startWidget, showSheet }: FlowParts) {
  let widget: { key: string; check: SignupCheckWidget } | null = null;
  let sheet = CLOSED_SHEET;
  let trouble: SignupCheckTrouble | null = null;
  let press: Press | null = null;
  let presses = 0;
  let wait: Wait | null = null;

  function show(next: SignupCheckSheet) {
    sheet = next;
    showSheet(next);
  }

  function hideSheet() {
    if (sheet.open) show({ ...sheet, open: false });
  }

  function showTrouble(content: SignupCheckTrouble) {
    trouble = content;
    show({ content, open: true, press: presses });
  }

  function stopWidget() {
    widget?.check.remove();
    widget = null;
  }

  function widgetFor(key: string, restartFailed: boolean) {
    if (widget && (widget.key !== key || (restartFailed && widget.check.status() === 'failed'))) stopWidget();
    widget ??= { key, check: startWidget(key, followWidget) };
    return widget.check;
  }

  function followWidget() {
    if (!widget) return;
    if (wait) {
      continueWait(widget.check, wait);
      return;
    }
    const stillWaiting = sheet.open && (sheet.content === 'slow' || sheet.content === 'blocked');
    const { status, freshToken } = widget.check;
    if (stillWaiting && (status() === 'needs-tap' || freshToken())) showTrouble('ready');
  }

  function continueWait(check: SignupCheckWidget, { finish, startTimer, stopTimer }: Wait) {
    const token = check.freshToken();
    if (token) {
      finish(token);
      return;
    }
    switch (check.status()) {
      case 'failed':
        finish(null);
        showTrouble('blocked');
        break;
      case 'unsupported':
        finish(null);
        showTrouble('unsupported');
        break;
      case 'needs-tap':
        stopTimer();
        show({ content: 'box', open: true, press: presses });
        break;
      case 'working':
      case 'passed':
        startTimer();
    }
  }

  function waitForToken(check: SignupCheckWidget) {
    return new Promise<string | null>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stopTimer = () => {
        clearTimeout(timer);
        timer = undefined;
      };
      const finish = (token: string | null) => {
        stopTimer();
        wait = null;
        resolve(token);
      };
      const startTimer = () => {
        timer ??= setTimeout(() => {
          finish(null);
          showTrouble('slow');
        }, LONGEST_WAIT_MS);
      };
      wait = { finish, startTimer, stopTimer };
      continueWait(check, wait);
    });
  }

  /** Undefined while the check is off, and null when this press ends without sending anything. */
  async function tokenForPress(thisPress: Press): Promise<string | null | undefined> {
    const lastTrouble = trouble;
    let key: string | null;
    try {
      key = await askForKey(lastTrouble !== null);
    } catch (error) {
      const sheetMissing = error instanceof SignupCheckMissingError;
      if (sheetMissing && thisPress.edited) return null;
      if (!lastTrouble || sheetMissing) throw error;
      // The words for a ready check don't mention the connection.
      if (!thisPress.closed && !thisPress.edited) showTrouble(lastTrouble === 'ready' ? 'slow' : lastTrouble);
      return null;
    }
    if (thisPress.closed) return null;
    if (key === null) {
      stopWidget();
      return undefined;
    }
    return thisPress.edited ? null : waitForToken(widgetFor(key, lastTrouble !== null));
  }

  /** Answers null when nothing was created and the sheet, or the student's own edit, says why. */
  async function send(request: (token?: string) => Promise<AccountProfile>): Promise<AccountProfile | null> {
    const thisPress: Press = { edited: false, closed: false };
    press = thisPress;
    presses++;
    let sentAgain = false;
    for (;;) {
      const token = await tokenForPress(thisPress);
      // The request holds the entries as they were at the press.
      if (token === null || (sentAgain && thisPress.edited)) return null;
      trouble = null;
      hideSheet();
      try {
        return await request(token);
      } catch (error) {
        widget?.check.discardToken();
        if (!(error instanceof SignupCheckError)) throw error;
        if (sentAgain || !newTokenCanPass(error, token)) {
          showTrouble(troubleAfter(error));
          return null;
        }
        sentAgain = true;
        trouble = 'refused';
      }
    }
  }

  /** Starts early, so most students never wait for the check. */
  function start() {
    askForKey(false)
      .then((key) => {
        if (key !== null && !widget) widgetFor(key, false);
      })
      .catch(() => {
        // The press asks again and reports what went wrong.
      });
  }

  /** An edit during a waiting press means the student isn't done, so nothing is sent. */
  function edited() {
    if (press) press.edited = true;
    if (!wait) return;
    wait.finish(null);
    hideSheet();
  }

  function endPress() {
    if (press) press.closed = true;
    wait?.finish(null);
  }

  function closeSheet() {
    endPress();
    hideSheet();
  }

  function stop() {
    endPress();
    stopWidget();
  }

  return { start, send, edited, closeSheet, stop };
}

export type SignupCheckFlow = ReturnType<typeof signupCheckFlow>;
