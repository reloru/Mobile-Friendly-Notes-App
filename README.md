# Notes

A phone-first notes app for AI work: image and video prompts, Suno songs, and
pasted chat transcripts. It installs to the iPhone home screen, works offline,
and syncs through your own Cloudflare account.

Live: https://notes.reloru.workers.dev

## What it does

- **Note types built for the job.** Each type has its own fields:
  - **Image prompt:** prompt, negative prompt, tool, aspect ratio, parameters, results.
  - **Video prompt:** prompt, camera and motion, negative prompt, tool, aspect ratio, duration, results.
  - **Song (Suno):** title, lyrics, style of music (with a character count), exclude styles, results.
  - **Chat transcript:** the raw paste, its source, a link, and your analysis notes.
  - **Note**, for anything else.
  - **Snippet**, for reusable phrases.
- **One-tap copy.** Every card has a copy button. Every field in the editor has its own Copy button, and
  "Copy all" lays the prompt out ready to paste into a generator.
- **AI assist** (Workers AI, Gemma 4), under the sparkle button:
  - Improve an image or video prompt, then save the result as a variant or replace the prompt (with undo).
  - Suggest a Suno style of music from your lyrics.
  - Suggest a title and tags.
  - Summarize a transcript into an overview, key points, decisions, reusable prompts and open questions.
  - Nothing changes until you choose.
- **Transcript reader.** Pasted chats from ChatGPT, Claude, Gemini and others split into speaker bubbles,
  each with a copy button, find-in-transcript and message counts. The raw paste is never altered.
- **Suno helpers.** One-tap section tags ([Verse], [Chorus], [Bridge]…) drop in on their own line.
  Lyrics and style of music show character counts, and title, style, exclude styles and lyrics each copy separately.
- **Snippets.** Save reusable phrases, such as "cinematic lighting, 35mm film grain", and insert them into a prompt or
  style with one tap. You can also select text in any note and choose "Save selection as snippet".
- **Variants.** Duplicate a prompt to try a change, and keep a link back to the original.
- **Find things fast.** Full-text search (type `#tag` for tags), type filters, pins and tags.
- **Offline first.** Notes are stored on the device and sync when you're online. A badge shows the sync state.
- **Backup.** Export everything to a JSON file (on iPhone, through the share sheet), and import it back.
- **Private.** One password, stored as a Cloudflare secret. The session cookie is HttpOnly and lasts 400 days.

## Ideas and roadmap

Built:
- [x] Note types for image, video, song, transcript, plain note and snippet
- [x] Per-field copy, copy all, share sheet
- [x] Tags, pins, search, type filters, duplicate as variant
- [x] Offline storage plus sync to Cloudflare D1, installable as a home-screen app
- [x] AI assist: improve a prompt, suggest a Suno style, suggest a title and tags, summarize a transcript
- [x] Transcript reader that splits a pasted chat into speaker turns
- [x] Lyric section buttons for Suno
- [x] Snippet picker that inserts saved phrases into any prompt
- [x] Export and import as JSON

Later:
- [ ] Prompt templates with fill-in blanks, e.g. `{subject} in {style}, {lighting}`
- [ ] Rate results (1–5) and sort by what worked
- [ ] Attach output images or audio (R2 storage)
- [ ] Pull prompts out of a transcript into their own notes
- [ ] Share a single note as a read-only link
- [ ] Version history per note

## How it works

- `src/` is the frontend, written in Preact and built with Vite. Notes live in IndexedDB, and
  `src/lib/sync.ts` pushes local edits and pulls remote ones.
- `worker/` is the Cloudflare Worker. It serves the built app, handles sign-in (`worker/auth.ts`)
  and runs `/api/sync` against D1 (`worker/sync.ts`).
- `shared/note.ts` holds the note shape and validation that both sides use.
- When two devices edit the same note, sync keeps the newer edit. Deletions sync too.

## Development

```sh
npm ci
npm run check                    # typecheck + unit tests + build
echo 'APP_PASSWORD=local-dev-password-123' > .dev.vars
npm run db:migrate:local
npm run dev                      # builds, then serves on http://localhost:8787
BASE_URL=http://127.0.0.1:8787 APP_PASSWORD=local-dev-password-123 node scripts/e2e.cjs
```

`scripts/e2e.cjs` drives the preinstalled Playwright Chromium at an iPhone size and a desktop size.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`, which:

1. Runs the checks.
2. Applies D1 migrations (`wrangler d1 migrations apply DB --remote`).
3. Runs `wrangler deploy`, then smoke-checks the live URL.

Pull requests run the checks only.

One-time setup:
- Actions secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Worker secret: `APP_PASSWORD`, at least 12 characters. Set it with `wrangler secret put APP_PASSWORD`;
  it persists across deploys.

Changing `APP_PASSWORD` signs out every device.

## License

MIT
