# Poll Position — under the hood

The technical side of [poll-position.pedrovicente.pt](https://poll-position.pedrovicente.pt).
For the friendly tour, see the [README](README.md).

A small [Preact](https://preactjs.com) site built with [Vite](https://vite.dev), served by a
**Cloudflare Worker** that also runs the server code. The poll itself lives in one
**SQLite-backed Durable Object**, which pushes live updates to every browser over WebSockets.
Everything fits in one free Cloudflare account.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Preact UI<br/>src/app.jsx"]
    STORE["Store<br/>src/store.js"]
  end

  subgraph Worker["Cloudflare Worker · poll-position"]
    ROUTE["fetch()<br/>worker/index.js"]
    ASSETS["Static assets<br/>dist/"]
    subgraph DO["Durable Object · Poll"]
      OPS["Operations & permissions<br/>worker/ops.js"]
      STATE["PollState<br/>worker/poll.js"]
      SQL[("SQLite")]
    end
  end

  UI <--> STORE
  STORE -- "GET /, /assets/*" --> ASSETS
  STORE <-- "WebSocket /api/ws" --> ROUTE
  ROUTE --> DO
  OPS --> STATE --> SQL
```

| Piece | Where |
| --- | --- |
| Static site (Vite + Preact) | Worker static assets, built to `dist/` |
| Server | Worker — [`worker/index.js`](worker/index.js) |
| Data | One Durable Object with SQLite — [`worker/poll.js`](worker/poll.js) |
| Master password | Worker secret `ADMIN_PASSWORD` |
| Domain | `poll-position.pedrovicente.pt` (Worker custom domain) |

### Requests

- `/api/ws` — upgraded to a WebSocket and handed to the single `Poll` Durable Object
  (`getByName('main')`). Connections from another origin are refused with `403`.
- `/api/*` — anything else is `404`.
- Everything else — served from `dist/` by the assets binding, with single-page-app fallback.

### Data model

`PollState` keeps four SQLite tables and an in-memory copy of all of them:

| Table | Columns |
| --- | --- |
| `settings` | `key`, `value` — `votesMode` (`always` / `reveal`) and `theme` |
| `questions` | `id`, `text`, `ord`, `revealed`, `kind` (`open` / `choice`), `vote_limit` (1–3) |
| `answers` | `id`, `question_id`, `text`, `at` |
| `votes` | `question_id`, `voter`, `answer_id` (primary key over all three) |

Every operation writes to SQLite first and then updates memory. Building what each person sees
never reads SQLite, so rows are only read when the object wakes up.

Columns added after the first version (`kind`, `vote_limit`) are created when the object wakes
up, if they're missing — so a poll that already has data upgrades in place.

### Protocol

JSON messages over the WebSocket:

| Direction | Message | Meaning |
| --- | --- | --- |
| site → server | `{ t: 'hello', voter, token? }` | Identifies the browser (and the manager session) |
| site → server | `{ t: 'op', id, op, args }` | Asks for an operation (see [`worker/ops.js`](worker/ops.js)) |
| site → server | `{ t: 'login', id, password }` | Enters manager mode |
| site → server | `{ t: 'logout' }` | Leaves manager mode |
| site → server | `ping` | Keep-alive, answered with `pong` without waking the object |
| server → site | `{ t: 'state', state }` | Everything this person may see, always complete |
| server → site | `{ t: 'reply', id, ok, error?, code?, token? }` | Result of an `op` or `login` |

The Durable Object uses the WebSocket Hibernation API, so idle connections cost nothing.
Changes in quick succession (a burst of votes) are grouped into one update per person.
The browser reconnects with backoff, and right away when the tab or the network comes back.

### Rules the server enforces

- **Votes** — each browser has a random 128-bit id kept in `localStorage` and known only to the
  server. The server allows one vote per answer, up to the question's limit (1 to 3, chosen by
  the manager when creating it; 3 unless they say otherwise). With a limit of 1, voting for
  another answer moves the vote.
- **Pre-defined options** — a `choice` question is created together with its 2 to 12 options.
  Only the manager can add or delete options; participants can only vote. An `open` question
  takes answers from anyone.
- **Hidden votes** — while a question isn't revealed, participants get `votes: null` and the
  list in arrival order. The manager gets the counts, in the same order, without a ranking.
- **Manager** — the password is compared with `ADMIN_PASSWORD` in constant time. A correct
  password returns a session token, `HMAC-SHA256(password, fixed label)`, kept in that tab's
  `sessionStorage`. Changing the password invalidates every token. Wrong attempts wait 1 s.
- **Input** — questions up to 300 characters, answers and options up to 280, messages up to 8 KB.

Without logins, "a person" is a browser: another browser or a private window gets a fresh set
of votes.

## Requirements

[Node.js](https://nodejs.org) 22 or newer. The tests use the built-in `node:sqlite`.

## Local development

```bash
npm ci
cp .dev.vars.example .dev.vars   # ADMIN_PASSWORD for local manager mode
npm run dev                      # builds the site and runs wrangler dev on :8787
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Builds `dist/` and runs the Worker, Durable Object and local data with `wrangler dev` |
| `npm run dev:ui` | Vite dev server only (UI work with hot reload, no server) |
| `npm test` | Tests the server logic against real SQLite (`node:sqlite`) |
| `npm run build` | Builds the site into `dist/` |
| `npm run deploy` | Builds and deploys with Wrangler (needs Cloudflare credentials) |

Local data lives in `.wrangler/` and never touches the published poll.

### Adding a theme

1. Add it to the list in [`src/lib/themes.js`](src/lib/themes.js).
2. Define its colours and motifs in [`src/themes.css`](src/themes.css).
3. Draw its mark in [`src/theme-mark.jsx`](src/theme-mark.jsx).

## Deployment

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs on every pull request
(tests and build) and on every push to `main` (tests, build and `wrangler deploy`). The
master password goes up as a Worker secret through `--secrets-file` and never reaches the site.

### One-time setup

1. In Cloudflare, under **Manage account → Account API tokens**, create a token from the
   **Edit Cloudflare Workers** template for the account that holds `pedrovicente.pt`.
2. In GitHub, under **Settings → Secrets and variables → Actions**, add:

   | Secret | Value |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | the token from step 1 |
   | `CLOUDFLARE_ACCOUNT_ID` | the Account ID from the Cloudflare dashboard |
   | `ADMIN_PASSWORD` | the master password (12+ characters recommended) |

3. Push to `main`, or run **Actions → Deploy → Run workflow**.

The first deploy creates the Worker, the Durable Object and the custom domain; the certificate
can take a few minutes. To **change the password**, update the `ADMIN_PASSWORD` secret and run
the workflow again — or run `npx wrangler secret put ADMIN_PASSWORD`.

Instead of GitHub Actions, you can connect the repository in **Workers & Pages → Create →
Import a repository** (build `npm run build`, deploy `npx wrangler deploy`) and set
`ADMIN_PASSWORD` under the Worker's **Settings → Variables and Secrets**.

### Free plan limits

| Resource | Free allowance |
| --- | --- |
| Worker requests | 100,000 per day, reset at midnight UTC |
| Durable Object rows read | 5 million per day |
| Durable Object rows written | 100,000 per day |
| Durable Object storage | 5 GB in total |

Each vote, answer or manager change is roughly one row write. Reads only happen when the
object wakes up, since the poll is kept in memory — a busy meeting stays well inside the limits.
