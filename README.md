# FlowForge AI

A visual workflow automation app: connect a webhook or a schedule to AI, if/else branches, HTTP requests and email, then inspect what every run did and run it again.

**Try it:** https://flowforge-ai-lyart.vercel.app. The button "Coba demo tanpa daftar" opens a shared workspace with three workflows and their history.

```mermaid
flowchart LR
  B[Browser] -->|pages, server actions| N[Next.js on Vercel]
  X[Any form or app] -->|POST webhook| N
  N <-->|row-level security| P[(Supabase PostgreSQL)]
  N -->|queue a run, set a schedule| Q[Upstash QStash]
  Q -->|signed message, with retries| N
  N --> G[Gemini]
  N --> R[Resend]
  N --> H[Other APIs]
```

Built with Next.js 16, TypeScript (strict), Supabase (PostgreSQL and Auth), Drizzle ORM, Upstash QStash, the Vercel AI SDK with Gemini, Resend, React Flow 13, Zustand, Tailwind CSS and Vitest. The interface is in Indonesian.

## How a run works

```mermaid
sequenceDiagram
  participant S as Sender
  participant W as Webhook
  participant D as PostgreSQL
  participant Q as QStash
  participant E as Worker
  S->>W: POST /api/webhooks/wh_…
  W->>D: store run (PENDING) with a copy of the graph
  W->>Q: queue { runId }
  W-->>S: 202 { executionId }
  Q->>E: signed message
  E->>D: take the lease
  loop every step, in topological order
    E->>E: fill in templates, do the work
    E->>D: store input, output, duration
  end
  E->>D: SUCCESS or FAILED, release the lease
```

- **A crash costs one step at most.** Every finished step is stored at once. The next delivery reads them back and carries on.
- **Two deliveries, one run.** A worker takes a lease on the run in a single `UPDATE`. A second worker gets nothing and answers 503, so the queue tries again later.
- **Long workflows do not hit the time limit.** After 45 seconds of work the run goes back to the queue and a fresh worker continues it.
- **Retries only where they help.** Timeouts, 429 and 5xx are tried three times with growing, random pauses. A 404 fails at once. Each attempt sends the same `Idempotency-Key`.
- **At least once, not exactly once.** If a worker dies between sending a request and storing the result, that one request is sent again. The key lets the receiver notice.

## How a schedule works

An active workflow with a cron trigger has one QStash schedule, named after the workflow. `syncSchedule` compares what is stored with what should exist and creates, updates or removes it after every save.

- **One message, one run.** QStash repeats a message until it is answered. The id of the run is derived from the id of the message, so a repeat finds the existing run and carries on.
- **"Active" is a promise.** If QStash refuses a schedule, the changes stay saved but the workflow is switched off, and the editor says why.
- **Nothing is left behind.** If removing a schedule fails, its next message finds no active workflow and removes the schedule itself.
- **The free plan is shared.** It allows 10 schedules and 1,000 messages a day, so a workspace gets two active schedules, at most every 15 minutes. The public demo gets none.

## How history and replay work

Every run keeps a copy of the graph and of the data at each step, so editing a workflow never changes what an old run shows. A replay is a new run: the old data on the workflow as it is saved now, because a replay usually follows a fix. Both runs link to each other.

The history page reads one page at a time with a cursor (`created_at`, `id`) instead of an offset, so new runs arriving meanwhile cannot repeat or hide rows.

## How outgoing requests are kept safe

| Risk | What stops it |
| --- | --- |
| A workflow calls `169.254.169.254` or another internal address (SSRF) | The address is checked after DNS, on the connection that is really opened, and again on every redirect |
| A redirect carries a token to another server | Custom headers are dropped when the origin changes |
| Data from outside changes the target address | Values inside a URL are percent-encoded |
| Data from outside breaks or extends a JSON body | Values are escaped according to where they stand |
| Data from outside adds an email recipient | The address is checked again after templates are filled in |
| A secret ends up in the log | Inputs are logged with `***`, and known secrets are removed from answers and error messages |
| Workflows trigger each other for ever | Requests made by a workflow are marked, and the webhook refuses them |
| The public demo is used to spam or attack | Demo emails are simulated, demo requests only reach the built-in demo services, and AI calls have a daily limit |

## How access works

The server connects as `flowforge_app`. For every query made on behalf of a signed-in user it switches to `flowforge_member` inside the transaction (`asUser` in `src/lib/db/client.ts`), so PostgreSQL row-level security decides which rows exist for that person. The Supabase browser roles `anon` and `authenticated` have no access to the schema, and the app does not use the service role key.

| Risk | What stops it |
| --- | --- |
| A query forgets to filter by workspace | Row-level security hides the other rows |
| A run is attached to another workspace's workflow | Composite foreign keys on `(id, workspace_id)` |
| The database leaks | Credentials are AES-256-GCM encrypted, and the key is only in the server environment |
| An encrypted value is copied into another workspace | Workspace and name are authenticated with the value, so decryption fails |
| A page tries to show a stored credential | `flowforge_member` has no permission to read `encrypted_value` |
| A demo visitor types a real API key | In the shared demo, the server stores a generated dummy instead |

Everything lives in the schemas `flowforge` and `flowforge_private`, so the app can share a Supabase project with other apps.

## How a workflow is checked

A workflow is a directed graph stored as JSON. The same functions in `src/lib/workflow` run in the editor, for instant feedback, and again on the server, because a browser can send anything.

- **Never stored:** circles (found with a depth-first search in `findCycle`), edges to missing steps, and anything but exactly one trigger. The editor refuses such a connection while the line is still being drawn.
- **Stored but not activated:** empty fields, steps that the trigger never reaches, templates that point to a later step, unknown credentials and conditions that do not parse.
- **Conditions** such as `{{ai_1.output.score}} > 80 && {{ai_1.output.category}} == 'HOT'` go through a hand-written parser in `expression.ts`. There is no `eval`, and the language has no function calls.
- **Two people, one workflow:** every save carries the version it started from. If someone else saved in between, nothing is overwritten.

## Run it locally

You need Node.js 22, PostgreSQL 16 or newer, and a Supabase project (local or hosted).

1. Run the files in `supabase/migrations` in order, as an admin user.
2. Give the server role a password: `alter role flowforge_app password '…'`.
3. Copy `.env.example` to `.env.local` and fill it in. `openssl rand -base64 32` makes the encryption key.
4. For the demo button, run `supabase/demo.sql` (the command is in the file).
5. `npm install`, then `npm run dev`.

The tests rebuild a separate database from the same migrations:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/flowforge_test npm test
```

GitHub Actions runs the type check, the linter, the tests and a production build on every push and pull request (`.github/workflows/ci.yml`). It needs no secrets: Gemini, Resend and QStash are replaced in the tests.

## Where things are

| Path | What it does |
| --- | --- |
| `supabase/migrations` | Tables, access rules and sign-up trigger |
| `src/lib/crypto.ts`, `src/lib/secrets.ts` | Encryption and the credentials vault |
| `src/lib/workflow` | Shape of a workflow, graph algorithms, templates, conditions and checks |
| `src/lib/engine` | The engine: queue, worker, schedules, templates, HTTP, AI and email steps |
| `src/lib/runs.ts` | History, one run, replay |
| `src/lib/workflows.ts` | Loading, saving and activating a workflow |
| `src/components/editor` | The visual editor. `store.ts` holds its state and undo history |
| `src/lib/demo` | Demo workflows and their run history |
| `src/components/run-inspector.tsx`, `track-diagram.tsx` | Shows one run on its track plan, step by step |
| `docs/BELAJAR.md` | Study guide, in Indonesian |

Made by Andi Bachdar DD, with Claude as a coding assistant.
