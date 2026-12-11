import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('./**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function appFiles(files: Record<string, string>, call: string): [string, string][] {
  return Object.entries(files).filter(([file, source]) => !file.endsWith('.test.tsx') && source.includes(call));
}

function modalsIgnoringPause(files: Record<string, string>): string[] {
  return appFiles(files, 'openModalDialog(')
    .filter(([, source]) => !source.includes('InteractionPausedContext'))
    .map(([file]) => file);
}

describe('modal dialogs', () => {
  it('keeps the confirmation list recipe in the shared component', () => {
    const owners = Object.entries(sources)
      .filter(([file]) => !file.endsWith('.test.tsx'))
      .filter(([, source]) => source.includes('action-confirmation-list'))
      .map(([file]) => file);

    expect(owners).toEqual(['./shared/ui/ConfirmationList.tsx']);
  });

  it('open through the shared opener, so the page behind keeps its scrollbar space', () => {
    expect(appFiles(sources, 'openModalDialog(')).not.toEqual([]);
    expect(appFiles(sources, '.showModal(').map(([file]) => file)).toEqual([]);
  });

  it('respond when the session check pauses private interactions', () => {
    expect(modalsIgnoringPause(sources)).toEqual([]);
  });

  it('detects a modal that never reads the paused state', () => {
    expect(
      modalsIgnoringPause({
        './Ignores.tsx': 'openModalDialog(dialog.current);',
        './Responds.tsx': 'useContext(InteractionPausedContext); openModalDialog(dialog.current);',
        './Opens.test.tsx': 'openModalDialog(dialog.current);',
      }),
    ).toEqual(['./Ignores.tsx']);
  });
});
