# Revue

Revue helps you remember what you learn with flashcards. In a five-card trial, answer each question from memory, then check the answer and its source.

**[Try Revue at revuetayo.com](https://revuetayo.com).** Choose **Start studying**, pick a subject, then select **Try 5 cards**. You don't need an account.

## What you can try

Choose one of three Taglish sets: Tag-ulan Na on PAGASA wind signals, Totoo Ba Yan? on Philippine nature, or Watawat at Lupang Hinirang on the flag and anthem laws. Rate each attempt and share the set with a classmate. Trial ratings aren’t saved. The example schedule illustrates when a card could return.

Invited pilot learners can manage previously saved sets in Library. Removing a set keeps its progress. The three public samples are for practice.

## Help and feedback

For questions, card corrections, account help, or privacy requests, email [revuetayo@gmail.com](mailto:revuetayo@gmail.com). Requests are handled personally.

## Technical overview

Revue uses a React frontend and a Spring Boot backend with PostgreSQL. One application serves the web interface and API. The backend groups catalog, accounts, and review scheduling into separate modules.

Run `make e2e` for the critical student journeys that CI checks. Add the `@student-journey` tag when a case protects a student outcome that depends on a real browser or the deployed app. Use `make browser-regressions` for the full browser suite, which also runs in the local pre-push gate.

The [public-page styles](frontend/src/shared/ui/public-page.css) define the Open layout. Use `public-page-column page-gutters` for the header and main column inside `public-page-surface`. The shared grid uses 16 px on narrow phones, 20 px on standard phones, 32 px on tablets, and 56 px on wide desktops before the content reaches its width cap. Use `public-page-title` for headings and reserve `public-page-title-accent` for the landing hero. Pair `public-page-card` with `rounded-card` for the lightly tinted squircle surface. Keep forms, policy text, and active trial cards in narrower inner columns.

## Pilot signup deployment

Set `REVUE_PILOT_INVITE_CODE` in the web service’s secret store to open pilot signup. Generate a high-entropy code and share it privately. Learners enter it at `/join`, then have 15 minutes to open or refresh `/register` in the same browser session.

Rotate the code by replacing the secret with a fresh value and restarting every serving instance. Grants from the previous value expire when they reach an instance using the new value. Remove the secret and restart all instances to close new signup. Existing learners can still sign in, and public practice remains available.

## License and credits

All rights reserved. This repository has no open-source license.

Study cards credit their sources. The [Inter font license](frontend/public/fonts/inter-LICENSE.txt) is included. The Java style configuration is adapted from [Checkstyle's Google profile](https://checkstyle.org/google-style.html).
