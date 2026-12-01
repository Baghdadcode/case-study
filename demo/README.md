# Card overview demo

This is strictly for demo purposes.

A small React + Vite web app that renders the card overview screen from the design, using the
Card API. It is a demo client for the case study, not part of the backend.

## Run

Start the API first (from the repo root): `docker compose up -d --build`. Then:

```bash
cd demo
npm ci
npm run dev        # http://localhost:5173, calls the real API on :3000
```

Without Docker, use the Prism mock instead. Run `npm run mock` in the repo root, then
`npm run dev:mock` here. The mock keeps no state, so activating a card doesn't stick.

Vite forwards `/api` to the backend ([vite.config.ts](vite.config.ts)). The browser only
talks to Vite, so the API needs no CORS setup.

## API types

The response types are generated from [`../docs/openapi.yaml`](../docs/openapi.yaml) into
`src/api-types.gen.ts` (with [openapi-typescript](https://openapi-ts.dev)), so the demo can't drift
from the contract. `dev`, `dev:mock`, `build` and `typecheck` regenerate the file first; to do it by
hand, run `npm run generate:api`. Commit the result: CI fails if the spec changed and the file wasn't
regenerated.

## What it shows

- The two demo users from the root README. Switch between them with the buttons above the phone.
  User A has an inactive card, User B an active one. Auth is mocked with the `x-user-id` header.
- Card selector, next invoice, remaining spend against the limit, the 3 latest transactions and
  "N more items" (`totalCount - 3`).
- **Activate card** (only for `INACTIVE` cards) calls `POST /cards/{id}/activate` and updates the
  screen. To reset User A's card: `docker compose restart db`.
- "N more items" opens the full list, paged with the API's cursor.
- Errors show the API's message and `traceId`.

Menu, the invoice and spend chevrons, and "Contact support" are placeholders.

## Files

- `src/api-types.gen.ts`: generated from `../docs/openapi.yaml`, don't edit by hand
- `src/api.ts`: type names taken from the generated file, and the fetch calls
- `src/format.ts`: money in öre to "5 400 kr", dates
- `src/App.tsx`: data loading, user switcher, errors
- `src/Overview.tsx`, `src/TransactionsView.tsx`, `src/TransactionRow.tsx`: the screens
