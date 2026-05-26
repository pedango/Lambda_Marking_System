# AGENTS.md

## Cursor Cloud specific instructions

### Overview

LeedPDF is a SvelteKit + TypeScript PDF annotation tool. The web app runs entirely client-side for core functionality (drawing, annotating PDFs). External services (Brave Search API, Appwrite, PostHog) are optional and gracefully degrade when not configured.

### Running the dev server

```bash
pnpm dev          # Starts Vite on http://localhost:5173
```

A `.env` file (copied from `.env.example`) is required for builds but not for `pnpm dev`. The dev server works without any API keys configured.

### Key commands

See `package.json` scripts. Summary:
- `pnpm dev` — development server (port 5173)
- `pnpm build` — production build (requires `.env` with at least placeholder values)
- `pnpm check` — TypeScript/Svelte type checking
- `pnpm test:run` — unit tests (vitest)
- `pnpm test:e2e` — E2E tests (playwright, requires `pnpm build` first)
- `pnpm lint` — ESLint (note: `eslint` CLI is not listed as a direct devDependency; this command currently fails)

### Gotchas

- **Build requires env vars**: `pnpm build` will fail if `PUBLIC_POSTHOG_KEY` and Appwrite env vars are not set. Copy `.env.example` to `.env` before building.
- **eslint CLI missing**: The `pnpm lint` command fails because `eslint` is not a direct dependency in `package.json` (only `@eslint/js` is present). The flat config at `eslint.config.js` is valid ESLint 9 format.
- **Pre-existing test failures**: 2 unit tests in `tests/unit/stores/drawingStore.test.ts` fail due to color constant changes that weren't reflected in tests (checks for `#2D3748` and `#FFEB3B` which no longer exist in the arrays).
- **Type check warnings**: `pnpm check` reports warnings about unused exports in `Toolbar.svelte` — these are pre-existing.
- **No database or Docker needed**: The app is fully client-side. No external services are required for local development.
