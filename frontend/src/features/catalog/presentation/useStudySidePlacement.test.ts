import { describe, expect, it } from 'vitest';
import { chooseStudySidePlacement } from './useStudySidePlacement';

const tabletLandscape = {
  viewportHeight: 768,
  remPixels: 16,
  toolbarBottom: 134,
  studyPanelHeight: 139,
  lowHeadingLeavesTooLittleRoom: false,
};

describe('chooseStudySidePlacement', () => {
  it('scrolls the right column with the page until the heading and panel are measured', () => {
    expect(chooseStudySidePlacement({ ...tabletLandscape, toolbarBottom: null, keyboard: null }).placement).toBe(
      'scrollsWithPage',
    );
  });

  it('pins the right column below the panel only when 18rem is left under it', () => {
    expect(chooseStudySidePlacement({ ...tabletLandscape, keyboard: null }).placement).toBe('belowPanel');
    expect(chooseStudySidePlacement({ ...tabletLandscape, viewportHeight: 480, keyboard: null }).placement).toBe(
      'scrollsWithPage',
    );
  });

  it('covers the panel while typing when 18rem is left under the heading', () => {
    const portrait = { ...tabletLandscape, viewportHeight: 1024, keyboard: { top: 55, height: 600 } };
    expect(chooseStudySidePlacement(portrait)).toEqual({
      placement: 'overPanel',
      aboveKeyboard: { top: 134, height: 521 },
    });
  });

  it('covers the heading while typing when the heading has not pinned yet and leaves too little room', () => {
    const atPageTop = { ...tabletLandscape, keyboard: { top: 0, height: 470 }, lowHeadingLeavesTooLittleRoom: true };
    expect(chooseStudySidePlacement(atPageTop)).toEqual({
      placement: 'overHeading',
      aboveKeyboard: { top: 0, height: 470 },
    });
  });

  it('follows the visible area once it is panned past the heading', () => {
    const portrait = { ...tabletLandscape, viewportHeight: 1024, keyboard: { top: 300, height: 600 } };
    expect(chooseStudySidePlacement(portrait).aboveKeyboard).toEqual({ top: 300, height: 600 });
  });

  it('covers the heading too while typing when the heading leaves less than 18rem above the keyboard', () => {
    expect(chooseStudySidePlacement({ ...tabletLandscape, keyboard: { top: 55, height: 340 } })).toEqual({
      placement: 'overHeading',
      aboveKeyboard: { top: 55, height: 340 },
    });
  });
});
