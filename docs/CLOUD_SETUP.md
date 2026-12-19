# Cloud sync setup (Supabase)

Quiz Master works completely offline with no account. Cloud sync is optional: it lets you sign in and keep
your history, library, bookmarks, mistake book, flashcards, notes and preferences identical on your phone and
computer. It runs on a free [Supabase](https://supabase.com) project - there is no server to host.

The app owner does this **once**. Everyone else just taps *Settings -> Account & Cloud Sync -> Create account*.

## 1. Create (or reuse) a Supabase project

1. Create a project at <https://supabase.com/dashboard> (the free plan is enough).
2. **Already use RJ Tracker Pro?** Reuse the same project. Everything here lives in separate `quiz_*` tables
   and functions, so it never touches the other app, and one sign-in works in both apps.

## 2. Create the tables (one minute)

1. Dashboard -> **SQL Editor** -> **New query**.
2. Paste the contents of [`supabase/quiz_schema.sql`](../supabase/quiz_schema.sql) (or use the
   **Copy setup SQL** button the app shows when the database is not set up yet) and press **Run**.
3. It is safe to run again later - it is idempotent.

What it creates, all protected by Row-Level Security (a signed-in user can only ever see their own rows):

| Object | Purpose |
| --- | --- |
| `quiz_sync_docs` / `quiz_sync_sections` | One versioned document per user, split into small sections |
| `quiz_sync_revisions` | The last 5 saved versions (restore points) |
| `quiz_devices` | The devices that have signed in |
| `quiz_sync_pull / push / restore / wipe` | The only way clients read and write sync data (version-checked) |
| `quiz_delete_my_data`, `quiz_delete_my_account` | Privacy controls shown in the app |
| `mcq-assets` (Storage bucket, `public = false`) | Private per-user image, SVG & HTML visual MCQ media (`uid/asset_id.ext`) |

Limits per user: 8 MB per section, 24 MB in total, 300 sections, 5 restore points. Quiz history is split per month,
and large sections are gzip-compressed on the device before upload.

## 3. Authentication settings

Dashboard -> **Authentication**:

- **Providers -> Email** must be enabled.
- **Confirm email**: switch it **off** for a private app (the free mailer is rate-limited), or leave it on and users
  confirm through the mailed link.
- **Allow new users to sign up**: leave on while people create their accounts, then switch it off if you want to
  close registration. Existing users keep working.
- **URL Configuration -> Site URL**: your web app address (for password-reset links), e.g.
  `https://<you>.github.io/quiz-master-pro/`.

## 4. Connect the app

Dashboard -> **Project Settings -> API**: copy the **Project URL** and the **publishable (anon) key**.
The anon key is designed to be public - it can do nothing without a signed-in user and Row-Level Security.
**Never** use the `service_role` key anywhere in this project.

In GitHub: repository **Settings -> Secrets and variables -> Actions -> Variables** and add

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | the Project URL, e.g. `https://abcd1234.supabase.co` |
| `SUPABASE_ANON_KEY` | the publishable (anon) key |

Re-run **Deploy web app** and push a version tag (or run **Build Android APK**) so the new builds contain them.

For local development copy `.env.example` to `.env.local` and fill in the same two values
(`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

## 5. Check that everything is ready

Run **Actions -> Cloud check -> Run workflow** (or `npm run check:cloud` with the two variables set). It prints one line per
item: project reachable, e-mail login enabled, sign-ups open or closed, tables installed, anonymous access locked down.
It is read-only - it never creates users or writes data.

## How sync behaves

- **Offline first.** The app always reads and writes the device. Sync is a background copy.
- **First sign-in on a device that already has data** and an account that already has data: the app asks whether to
  *merge* (recommended), *use the cloud copy* or *use this device*. A safety backup is saved first.
- **Two devices editing at once** are merged field by field. If both changed the very same value, the most recent
  sync wins and the other value is listed under *Sync log* so nothing is silently lost.
- **Deleting** something on one device deletes it everywhere (quiz results and library items go to the 30-day trash first, which also syncs).
- **Drafts & question details sync too:** Up to 5 active quiz drafts (`quiz_drafts`) and monthly question-detail shards (`qd:YYYY-MM`) sync across your devices so any device can resume a quiz or export full reports.
- **Changes arrive at once, not only on a timer.** After a push the device pings the account's other devices over Supabase Realtime (Broadcast: no data, only "something changed"), and they pull straight away. A resume from the background, a focus event and a reconnect each trigger one coalesced sync. Re-running `supabase/quiz_schema.sql` also adds `quiz_sync_docs` to the `supabase_realtime` publication (Postgres Changes as a second path). If Realtime is unavailable the app polls every 20 s instead. Sign-out removes the channels.
- **Data from another device is shown in place (soft refresh), never by restarting the app.** When a sync has written new data to the device, the app re-reads it without reloading the page: a running quiz, an open AI chat, a half-typed quiz on *Create* and your scroll position stay exactly as they are. Settings, history and the theme update at once; the read-only screens (Home, Practice, Stats, Progress) are rebuilt in place when you are idle, and a screen that you are working in (a quiz, a popup, a focused text field) is refreshed the moment you leave or close it. A *Restore* or *Use the cloud copy* that you start yourself still restarts the app once, on purpose.
- **A slow server is not an error.** Pull and push are tried twice (45 s each) before the engine gives up; a timeout, a gateway error (502 / 503 / 504) or a cancelled slow statement shows the badge as *waiting* (not a red error), and the engine retries by itself after 5, 10, 20, 40, then 60 s. Nothing is lost: the changes stay in the outbox.
- **Quiet while you answer.** A quiz draft is uploaded when you leave or background the app, and while answering at most every 90 s and only when your answers changed. "Change theme on every open" only changes what this device shows; it is not written to the synced theme setting, so opening the app on one device never makes the others restart or re-sync.
- **Waiting changes (outbox).** Edits made offline or during an outage wait in an outbox and retry with exponential backoff (2 s, 4 s, 8 s, ... capped). A successful sync clears them. After repeated failures the header badge says *Retry*; tapping it, or *Sync now*, retries immediately.
- **Reading from the cloud tables:** the sync tables are read-only for signed-in users (row-level security: `select` own rows only). All writes go through the `quiz_sync_*` functions, which check the account, the version and the section size, so a client can never overwrite another account or skip a conflict check.
- **Stays on the device:** AI keys (`qmp_user_api_keys` — never uploaded), caches, local backup snapshots and notification schedules.

## Troubleshooting

| Message | Fix |
| --- | --- |
| "Cloud database is not set up yet" | Run `supabase/quiz_schema.sql` (step 2) |
| "New sign-ups are turned off" | Enable sign-ups temporarily, or create the user in Authentication -> Users |
| "No internet connection" | Normal while offline; everything syncs when you are back online |
| "The server took too long to answer" | The Supabase server was slow (a paused or cold free project, or a weak connection). The app retries by itself; nothing is lost. If it keeps happening, open the Supabase dashboard and check that the project is awake |
| Header badge says *Retry* or *Offline (N)* | N changes are waiting in the outbox. Tap the badge to retry now; they are never lost |
| "Showing offline data. Tap to retry sync." | A quiz or report is not on this device yet; the app shows what it has. Tap *Retry*, or open Cloud sync > Sync now |
| Free project paused | Open the Supabase dashboard and restore the project |
| "rejected ... section too large" | One month of history exceeded 8 MB: export a backup, trim old results, sync again |

## Testing the database yourself

`npm run test:sql` applies the schema twice to a throw-away PostgreSQL database and runs 14 behavioural tests
(version conflicts, incremental pull, restore points and their cap, size limits, Row-Level Security isolation,
delete-my-data, delete-my-account, anonymous lock-out). CI runs the same tests on every change.

## Where to sign in

Tap **Sign in** in the header, the card on the dashboard, or open *Settings -> Account & Cloud Sync*. All of them use the same
account. If the build has no `SUPABASE_URL` / `SUPABASE_ANON_KEY`, the window says so instead of failing silently.
