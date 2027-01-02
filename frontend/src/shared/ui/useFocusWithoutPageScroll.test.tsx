import { render, renderHook } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { focusRequested } from './FocusRequestContext';
import { useFocusWithoutPageScroll } from './useFocusWithoutPageScroll';

let screen: HTMLDivElement;
let button: HTMLButtonElement;
let field: HTMLTextAreaElement;
let outsideField: HTMLTextAreaElement;

function usePointer(coarse: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: coarse,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function lastFocusCall(focus: ReturnType<typeof vi.spyOn>) {
  return { element: focus.mock.contexts.at(-1), options: focus.mock.calls.at(-1)?.[0] };
}

beforeEach(() => {
  screen = document.createElement('div');
  screen.tabIndex = -1;
  button = document.createElement('button');
  field = document.createElement('textarea');
  outsideField = document.createElement('textarea');
  screen.append(button, field);
  document.body.append(screen, outsideField);
  usePointer(true);
  renderHook(() => useFocusWithoutPageScroll({ current: screen }));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('focuses a field again without scrolling when focus moves into it', () => {
  button.focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  field.focus();

  expect(lastFocusCall(focus)).toEqual({ element: field, options: { preventScroll: true } });
  expect(document.activeElement).toBe(field);
});

it('moves focus to the focusable container when the keyboard leaves the field for the page', () => {
  field.focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  field.blur();

  expect(lastFocusCall(focus)).toEqual({ element: screen, options: { preventScroll: true } });
  expect(document.activeElement).toBe(screen);
});

it('gives a tap from the page body something to blur before the field takes focus', () => {
  expect(document.activeElement).toBe(document.body);

  field.dispatchEvent(new Event('touchstart', { bubbles: true }));

  expect(document.activeElement).toBe(screen);
});

it('leaves fields outside the screen to the browser', () => {
  button.focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  outsideField.focus();

  expect(lastFocusCall(focus)).toEqual({ element: outsideField, options: undefined });
});

function Sheet() {
  const sheet = useRef<HTMLDivElement>(null);
  useFocusWithoutPageScroll(sheet);
  return (
    <div ref={sheet}>
      <input aria-label="Name" />
    </div>
  );
}

it('blurs the focused field when its screen closes, so the keyboard is seen closing', () => {
  const sheet = render(<Sheet />);
  const name = sheet.getByRole('textbox', { name: 'Name' });
  name.focus();
  const blurred = vi.fn();
  name.addEventListener('blur', blurred);

  sheet.rerender(<p>Closed</p>);

  expect(blurred).toHaveBeenCalledOnce();
});

it('leaves a field outside the screen focused when the screen closes', () => {
  const sheet = render(<Sheet />);
  outsideField.focus();

  sheet.rerender(<p>Closed</p>);

  expect(document.activeElement).toBe(outsideField);
});

it('scrolls to a requested focus, except a field in an open dialog', () => {
  const sheet = document.createElement('dialog');
  const sheetField = document.createElement('input');
  sheet.append(sheetField);
  sheet.setAttribute('open', '');
  document.body.append(sheet);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  focusRequested(sheetField);
  expect(lastFocusCall(focus)).toEqual({ element: sheetField, options: { preventScroll: true } });

  const message = document.createElement('p');
  message.tabIndex = -1;
  sheet.append(message);
  focusRequested(message);
  expect(lastFocusCall(focus)).toEqual({ element: message, options: { preventScroll: false } });

  focusRequested(outsideField);
  expect(lastFocusCall(focus)).toEqual({ element: outsideField, options: { preventScroll: false } });
});

it('leaves focus alone with a mouse or trackpad', () => {
  document.body.replaceChildren();
  screen = document.createElement('div');
  screen.tabIndex = -1;
  field = document.createElement('textarea');
  screen.append(field);
  document.body.append(screen);
  usePointer(false);
  renderHook(() => useFocusWithoutPageScroll({ current: screen }));
  field.focus();

  field.blur();

  expect(document.activeElement).toBe(document.body);
});
