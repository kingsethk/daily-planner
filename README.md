# Progrex

A daily planner with cloud sync via Supabase.

**Live site:** https://progrexdaily.vercel.app (the older https://progrex-alpha.vercel.app also works)

Hosted on Vercel: every push to `main` deploys to production, and every other
branch gets its own preview link (`https://progrex-git-<branch>-progrex.vercel.app`).

## Setup (one time)

### 1. Run the database schema
- Supabase dashboard → SQL Editor → New Query
- Run `supabase/schema.sql`, then `supabase/calendar_tokens.sql`
- Then run each file in `supabase/migrations/` in date order
  (all of them are safe to run more than once)

### 2. Enable Email auth
- Supabase dashboard → Authentication → Providers
- Make sure Email is enabled (it is by default)
- Keep "Confirm email" on: new accounts must click the link in their email before signing in

### 3. Set the site URL (needed for magic links, sign-up confirmation and password reset)
- Supabase dashboard → Authentication → URL Configuration
- Site URL: `https://progrexdaily.vercel.app/`
- Redirect URLs:
  - `https://progrexdaily.vercel.app/**`
  - `https://progrex-alpha.vercel.app/`
  - `https://progrex-*-progrex.vercel.app/**` (Vercel preview links)

### 4. Vercel environment variables (for the calendar feed)
- `SUPABASE_URL`: the project URL
- `SUPABASE_SERVICE_KEY`: the service_role key. Server-only: never put it in
  frontend code or commit it. Add it to Preview too if you want the feed to work on preview links.

## File structure
```
progrex/
├── index.html            ← main app shell + auth screen
├── css/
│   ├── style.css         ← base styles
│   ├── tasks.css         ← task composer, task window, calendar day view
│   ├── goals-notes.css   ← goals and notes
│   └── mobile.css        ← phone layout (loaded last)
├── js/
│   ├── config.js         ← Supabase URL + public anon key
│   ├── db.js             ← database operations, offline queue, local cache
│   ├── auth.js           ← login, sign-up, magic link, forgot/reset password
│   ├── app.js            ← state management + Supabase integration
│   └── ui.js             ← all render functions
├── api/
│   ├── calendar/[token].js ← iCal feed (Vercel serverless function)
│   └── _lib/ical.js
├── tests/                ← `npm test`
└── supabase/
    ├── schema.sql
    ├── calendar_tokens.sql
    └── migrations/
```

## How offline works
- All writes go to the device instantly, then sync to Supabase in the background
- If offline, writes queue up and sync when back online
- On a new device: log in → data loads from the cloud automatically
- The copy on the device is kept small: tasks are stored compactly, and
  finished tasks older than 60 days are kept in the cloud only (they come
  back whenever you're online). Trimming the device copy never deletes anything from the cloud.
