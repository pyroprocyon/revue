import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ToastHost } from './ToastHost';
import { toast, type ToastMessage } from './toast';

function show(message: ToastMessage) {
  let handle!: ReturnType<typeof toast.show>;
  act(() => {
    handle = toast.show(message);
  });
  return () => act(handle.dismiss);
}

function workspace() {
  return (
    <>
      <main>
        <h1 tabIndex={-1}>Preview cards</h1>
      </main>
      <ToastHost />
    </>
  );
}

it('keeps focus on Undo when StrictMode reconnects the viewport', () => {
  render(<StrictMode>{workspace()}</StrictMode>);
  const dismiss = show({ tone: 'info', title: 'Card removed.', action: { label: 'Undo', focus: true, run() {} } });
  try {
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
  } finally {
    dismiss();
  }
});

it('dismisses only the chosen Undo toast and returns focus without running Undo', async () => {
  render(workspace());
  const run = vi.fn();
  const first = show({
    tone: 'success',
    title: 'Deck deleted.',
    detail: 'Biology',
    keepVisible: true,
    action: { label: 'Undo', run },
  });
  const second = show({
    tone: 'success',
    title: 'Deck deleted.',
    detail: 'Chemistry',
    keepVisible: true,
    action: { label: 'Undo', run },
  });
  try {
    const close = screen.getByRole('button', { name: 'Dismiss notification', description: 'Deck deleted. Biology' });
    close.focus();
    fireEvent.click(close);
    expect(screen.queryByRole('button', { name: 'Undo', description: 'Deck deleted. Biology' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo', description: 'Deck deleted. Chemistry' })).toBeDefined();
    expect(run).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Preview cards' })));
  } finally {
    first();
    second();
  }
});

it('allows closing pending feedback and ignores a late update to that notification', () => {
  render(workspace());
  let handle!: ReturnType<typeof toast.show>;
  act(() => {
    handle = toast.show({ tone: 'pending', title: 'Checking cards…' });
  });
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification', description: 'Checking cards…' }));
    act(() => handle.update({ tone: 'success', title: 'Cards checked.' }));
    expect(screen.queryByRole('status')).toBeNull();
  } finally {
    act(handle.dismiss);
  }
});

it('identifies each Undo action and restores keyboard focus when the focused action expires', async () => {
  vi.useFakeTimers();
  render(workspace());
  const at = Date.now();
  const dismissBiology = show({
    tone: 'success',
    title: 'Deck deleted.',
    detail: 'Biology',
    keepVisible: true,
    deadlineAt: at + 1_000,
    action: { label: 'Undo', run() {} },
  });
  const dismissChemistry = show({
    tone: 'success',
    title: 'Deck deleted.',
    detail: 'Chemistry',
    keepVisible: true,
    deadlineAt: at + 2_000,
    action: { label: 'Undo', run() {} },
  });
  try {
    const biology = screen.getByRole('button', { name: 'Undo', description: 'Deck deleted. Biology' });
    const chemistry = screen.getByRole('button', { name: 'Undo', description: 'Deck deleted. Chemistry' });
    expect(document.activeElement).toBe(document.body);
    biology.focus();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(biology.isConnected).toBe(false);
    expect(chemistry.isConnected).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Preview cards' }));
  } finally {
    dismissBiology();
    dismissChemistry();
    vi.useRealTimers();
  }
});

it.each([
  { tone: 'success' as const, title: 'Deck deleted.', focusTitle: true },
  { tone: 'info' as const, title: 'Card removed.', action: { label: 'Undo', focus: true, run() {} } },
])('returns focus to the page when $title is replaced after reconnecting', async (message) => {
  render(<StrictMode>{workspace()}</StrictMode>);
  const dismissFirst = show(message);
  const heading = screen.getByRole('heading', { name: 'Preview cards' });
  const focusTarget = message.action ? screen.getByRole('button', { name: 'Undo' }) : screen.getByText(message.title);
  await act(async () => {});
  expect(document.activeElement).toBe(focusTarget);
  const dismissSecond = show({ tone: 'error', title: 'Couldn’t load more cards.' });
  try {
    await waitFor(() => expect(document.activeElement).toBe(heading));
    dismissSecond();
    expect(screen.getByText(message.title)).toBeDefined();
    expect(document.activeElement).toBe(heading);
  } finally {
    dismissSecond();
    dismissFirst();
  }
});

it('keeps keyboard focus in the notification while Undo runs, then returns it to the page', async () => {
  render(workspace());
  let handle!: ReturnType<typeof toast.show>;
  act(() => {
    handle = toast.show({ tone: 'success', title: 'Card deleted.', action: { label: 'Undo', run() {} } });
  });
  try {
    screen.getByRole('button', { name: 'Undo' }).focus();
    await act(async () => handle.update({ tone: 'pending', title: 'Restoring card…' }));
    const dismiss = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(document.activeElement).toBe(dismiss);

    await act(async () => handle.update({ tone: 'success', title: 'Card restored.' }));
    expect(document.activeElement).toBe(dismiss);
  } finally {
    await act(async () => handle.dismiss());
  }
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Preview cards' }));
});

it('leaves focus alone when the learner left the notification before its action disappeared', async () => {
  render(workspace());
  let handle!: ReturnType<typeof toast.show>;
  act(() => {
    handle = toast.show({ tone: 'success', title: 'Card deleted.', action: { label: 'Undo', run() {} } });
  });
  try {
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    undo.blur();
    await act(async () => {});
    await act(async () => handle.update({ tone: 'pending', title: 'Restoring card…' }));
    expect(document.activeElement).toBe(document.body);
  } finally {
    await act(async () => handle.dismiss());
  }
  expect(document.activeElement).toBe(document.body);
});

it('stays above the tab bar of the page that opens while it shows', async () => {
  vi.stubGlobal('innerWidth', 390);
  const tabBar = (top: number) => {
    const nav = document.createElement('nav');
    nav.className = 'workspace-navigation';
    nav.style.position = 'fixed';
    nav.getBoundingClientRect = () => new DOMRect(0, top, 390, 58);
    return nav;
  };
  const first = tabBar(700);
  const next = tabBar(600);
  document.body.append(first);
  render(workspace());
  const dismiss = show({ tone: 'success', title: 'Changes saved.' });
  const bottom = () => document.querySelector<HTMLElement>('.toast-viewport')!.style.getPropertyValue('--toast-bottom');
  try {
    expect(bottom()).toBe(`${window.innerHeight - 700 + 12}px`);
    first.replaceWith(next);
    await waitFor(() => expect(bottom()).toBe(`${window.innerHeight - 600 + 12}px`));
  } finally {
    dismiss();
    next.remove();
  }
});
