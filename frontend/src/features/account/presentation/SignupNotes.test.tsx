import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { signupConsentVersions } from '../application/signupConsent';
import { PrivacyPage } from './PrivacyPage';
import { SignupNotes } from './SignupNotes';

function linesOf(page: HTMLElement) {
  const lines = [...page.querySelectorAll('h1, h2, p, summary > span, section a:not(p a)')].map((line) =>
    line.textContent.trim(),
  );
  return `${lines.join('\n')}\n`;
}

describe('signup notes', () => {
  it('opens the privacy notice in a new tab, so the form keeps its entries', () => {
    render(<SignupNotes />, { wrapper: MemoryRouter });
    const notice = screen.getByRole('link', { name: /^Privacy notice/ });
    expect(notice.getAttribute('href')).toBe('/privacy');
    expect(notice.getAttribute('target')).toBe('_blank');
  });

  // Each file keeps what one version said. If this fails, give the words a new date in signupConsent.ts, which makes a
  // new file. Updating an old file would change what earlier accounts are recorded as having seen.
  it.each([
    [`signup-notes-${signupConsentVersions.signupConsentVersion}`, SignupNotes],
    [`privacy-notice-${signupConsentVersions.privacyNoticeVersion}`, PrivacyPage],
  ])('keeps the words of %s', async (version, Words) => {
    const { container } = render(<Words />, { wrapper: MemoryRouter });
    await expect(linesOf(container)).toMatchFileSnapshot(`./shownWords/${version}.txt`);
  });
});
