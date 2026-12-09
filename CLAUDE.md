# CLAUDE.md

Phone-first notes app for AI prompts (image, video, Suno songs) and pasted chat transcripts.
Cloudflare Worker + static assets + D1. Live at https://notes.reloru.workers.dev (Worker name `notes`).

## Checks

Run before every PR; CI runs the same steps (`.github/workflows/ci.yml`):

```sh
npm run typecheck   # three tsconfigs: app (src+shared), worker (worker+shared), test
npm test            # vitest; worker tests run real SQL from migrations/ on node:sqlite (test/fake-d1.ts)
npm run build       # vite → dist/
```

Browser check (iPhone + desktop viewports) against a running app:

```sh
echo 'APP_PASSWORD=local-dev-password-123' > .dev.vars && npm run db:migrate:local
npm run dev   # background; serves http://127.0.0.1:8787
BASE_URL=http://127.0.0.1:8787 APP_PASSWORD=local-dev-password-123 node scripts/e2e.cjs <screenshot-dir>
```

The script uses the globally preinstalled Playwright/Chromium; Playwright is not a project dependency.
Add `RUN_AI=1` to also exercise the AI actions; the AI binding always calls real Workers AI, even under
`wrangler dev`. The login limiter allows 5 attempts per minute per IP and a run uses 5, so wait a minute
between runs.

## Deploy

- Push to `main` triggers `.github/workflows/deploy.yml`: checks, then `wrangler d1 migrations apply DB --remote`,
  then `wrangler deploy`, then a curl smoke check.
- Changes land through a PR, squash-merged. Never push to `main` directly.
- Secrets: Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The Worker secret `APP_PASSWORD`
  (at least 12 characters) is set with `wrangler secret put` and persists across deploys. Without it, every API
  route returns 503.
- D1 database `notes-db` (id in `wrangler.jsonc`). Schema changes go in a new file under `migrations/`.
  Never edit an applied migration.

## Layout

- `shared/note.ts`: the Note type, validation (`validateNote`) and size limits, used by both client and Worker.
- `worker/index.ts`: routing, Origin check on writes, session check. `worker/auth.ts`: HMAC session tokens keyed
  by `APP_PASSWORD`. `worker/sync.ts`: last-write-wins upsert plus a `seq` cursor pull.
- `worker/ai.ts` + `shared/ai.ts`: `/api/ai` on Workers AI (`AI_MODEL`, Gemma 4 with
  `chat_template_kwargs.enable_thinking: false`). It is rate-limited by `AI_LIMITER`. Tasks per note type are in
  `TASKS_FOR_TYPE`. `extractText` accepts both response shapes (`response` and `choices[0].message.content`).
  AI output is only ever a suggestion the user applies.
- `src/lib/transcript.ts`: speaker-label parser for pasted chats (tests in `test/transcript.test.ts`).
  `src/lib/text.ts`: snippet and section insertion.
- `src/lib/`: `db.ts` (IndexedDB: notes, outbox, meta), `store.ts` (signals and mutations), `sync.ts`
  (push outbox, pull pages), `noteTypes.ts` (per-type fields and copy formats), `ui.ts` (toast, clipboard, hash routing).
- `src/components/`: Preact screens. `public/`: manifest, service worker (`sw.js`), icons, `_headers` (CSP).

## Conventions

- Sync contract: the client stamps `updatedAt` (monotonic ms) and the server keeps the larger one. Deletes are
  tombstones (`deleted: true`), never row deletes.
- Respect D1 limits:
  - Rows up to 2 MB (notes are capped at `MAX_NOTE_BYTES`).
  - At most 100 bound parameters (pull pages are 100 rows).
  - SQL statements up to 100 KB, so always bind values.
  - Never run `LIKE '%…%'` on user input; search happens client-side.
- Suno and other tools' character limits change, so counters are advisory. Don't hardcode limits.
- iOS:
  - Inputs need a font size of at least 16px, or Safari zooms in.
  - Use `dvh` and the safe-area env vars.
  - Tap targets are at least 44px.
  - Call `clipboard.writeText` directly in the tap handler.
- New note types: add the type to `NOTE_TYPES` in `shared/note.ts` and an entry to `TYPE_DEFS` in `src/lib/noteTypes.ts`.
