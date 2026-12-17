# FlowForge AI

A visual workflow automation app: connect a webhook or a schedule to AI, if/else branches, HTTP requests and email, then inspect what every run did. It is being built in four phases.

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Auth, workspaces, encrypted credentials, row-level security, demo data | Done |
| 2 | Visual editor, variable autocomplete, graph validation | Done |
| 3 | Execution engine, webhook endpoint, queue worker | Next |
| 4 | Run inspector, replay, cron schedules, CI | Planned |

Built with Next.js 16, TypeScript (strict), Supabase (PostgreSQL and Auth), Drizzle ORM, React Flow 13, Zustand, Tailwind CSS and Vitest. The interface is in Indonesian.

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

## Where things are

| Path | What it does |
| --- | --- |
| `supabase/migrations` | Tables, access rules and sign-up trigger |
| `src/lib/crypto.ts`, `src/lib/secrets.ts` | Encryption and the credentials vault |
| `src/lib/workflow` | Shape of a workflow, graph algorithms, templates, conditions and checks |
| `src/lib/workflows.ts` | Loading, saving and activating a workflow |
| `src/components/editor` | The visual editor. `store.ts` holds its state and undo history |
| `src/lib/demo` | Demo workflows and their run history |
| `src/components/track-diagram.tsx` | Draws a workflow as a track plan |
| `docs/BELAJAR.md` | Study guide, in Indonesian |

Made by Andi Bachdar DD, with Claude as a coding assistant.
