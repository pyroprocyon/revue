import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { RouteErrorCard } from './RouteError';

it.each([
  { page: '/today', signedIn: true, loadsTheDocument: true },
  { page: '/today/', signedIn: true, loadsTheDocument: true },
  { page: '/Today', signedIn: true, loadsTheDocument: true },
  { page: '/', signedIn: false, loadsTheDocument: true },
  { page: '/library', signedIn: true, loadsTheDocument: false },
  { page: '/sets', signedIn: false, loadsTheDocument: false },
])(
  'the way out of a crashed $page loads the document only when it leads to the same page',
  ({ page, signedIn, loadsTheDocument }) => {
    render(
      <MemoryRouter initialEntries={[page]}>
        <RouteErrorCard signedIn={signedIn} />
      </MemoryRouter>,
    );
    const wayOut = screen.getByRole('link');
    let leftToTheBrowser = false;
    // jsdom can't load documents, so the click ends here after the router had its chance to take it.
    window.addEventListener(
      'click',
      (click) => {
        leftToTheBrowser = !click.defaultPrevented;
        click.preventDefault();
      },
      { once: true },
    );
    fireEvent.click(wayOut);

    expect(leftToTheBrowser).toBe(loadsTheDocument);
  },
);
