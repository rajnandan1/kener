# Kener — Agent Instructions

## Run

Dev needs Redis on `REDIS_URL`. On a fresh checkout, run `npm ci` and `npm run init:env`, then [start Redis on localhost](.github/CONTRIBUTING.md#development). `npm run dev` migrates and seeds the database before it starts. `npm run build` leaves out the docs site in `src/routes/(docs)/`. `npm run build-with-docs` keeps it.

## Finish a Change

1. Put a test next to new server logic (`apiCall.ts` and `apiCall.test.ts`). Name a component test `<component>.svelte.test.ts` so it runs in Chromium.
2. A change that reads, writes, or updates the database, or adds a migration or seed, must pass on SQLite, PostgreSQL, and MySQL. `npm test` runs on SQLite only. Run the change on the other two as the Database section of `CODING_STANDARDS.md` shows.
3. When the change alters what a user sees or can do, update every text that describes the old behavior: the docs in `src/routes/(docs)/docs/content/v4/`, the help text in `.svelte` files, the translations in `src/lib/locales/`, the API reference in `static/api-references/v4.json`, and `README.md`. Search those places for the setting key and its UI label, for example `rg -i 'is_hidden|hidden in status page|hidden monitor' src/routes src/lib/components src/lib/locales static/api-references/v4.json README.md`.
4. Format only the files you changed: `npx prettier --write <files>`. Some files elsewhere are not formatted yet.
5. Run `npm run check` and `npm test` until both pass. Run a single test with the npm script for its kind, so that it runs in UTC: `npm run test:client -- <file>` for a `.svelte.test.ts` file, and `npm run test:server -- <file>` for any other.

## Ask First

Ask the maintainer before you add a dependency, change the database schema or the `/api/v4` request and response shapes, or edit `.github/workflows/`, `Dockerfile`, or `docker-compose*.yml`. These changes can reach everyone who runs Kener, and a shipped migration or API change is hard to take back.

## Guides

- **Coding standards**: read `CODING_STANDARDS.md` before you write or review code that touches the database, a migration or seed, a timestamp, or an API route.
- **Skills**: read the matching `.claude/skills/<name>/SKILL.md` before you edit a `.svelte` or `.svelte.ts` file (`svelte-code-writer`), the docs site in `src/routes/(docs)/` (`documentation-writer`), Tailwind classes (`tailwindcss`), or `src/lib/components/ui/` (`ss-shadcn-svelte`).
- **Monitor types**: copy the closest existing type into each file where `rg -il <type> src static/api-references/v4.json` finds it, and add the new type to the monitor list in `README.md`. A type with no branch in `src/lib/server/services/service.ts` falls through to `NoneCall`: it runs no checks, reports no error, and passes `npm run check`.
- **Locales**: the app loads every `src/lib/locales/{code}.json` with no registration. `node scripts/check-translations.js` writes each locale's missing and unused keys to `translation-report.json`.
- **Environment variables**: `src/routes/(docs)/docs/content/v4/setup/environment-variables.md` documents each one. Add a new one there.
- **Issues**: read `docs/agents/issue-tracker.md` before you create, read, or update a GitHub issue in `rajnandan1/kener`, and `docs/agents/triage-labels.md` before you label one.
- **Domain docs**: read `docs/agents/domain.md` before you name a domain concept or record an architecture decision.
