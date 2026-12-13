# Supabase Setup

This guide connects a fresh Supabase project to Doodle Party. The app uses Supabase Postgres for game data and Supabase Realtime for live game updates.

## 1. Create a Supabase project

1. In the [Supabase Dashboard](https://supabase.com/dashboard), create a new project in your organization.
2. Choose a project name, database password, and region, then wait for provisioning to finish.

## 2. Create the database schema

1. Open `supabase/migrations/001_initial_schema.sql` from the repository.
2. In the Supabase project, open **SQL Editor**, create a query, and paste in the complete migration.
3. Run it and confirm the query completes successfully before continuing.

The migration creates the `rooms`, `players`, and `guesses` tables and the `increment_player_score` function, along with the app's other database functions and policies.

## 3. Enable Realtime for game tables

The migration adds `rooms`, `players`, and `guesses` to the `supabase_realtime` publication when it is available. In the Supabase Dashboard, open **Database > Publications > supabase_realtime** and verify all three tables are enabled; enable any that are missing. The app listens for Postgres changes on these tables; it also uses Realtime channels for drawing broadcasts and player presence.

## 4. Configure the local app

1. Copy `.env.example` to `.env.local` in the repository root.
2. In Supabase, open **Project Settings > API Keys** and copy the project URL and public client key into `.env.local`:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-public-client-key
   ```

   Use the public `anon` key or its publishable-key equivalent. Do not use a `service_role` or secret key in a `NEXT_PUBLIC_` variable; values with that prefix are exposed to the browser.

3. Start the app with `npm run dev`.

## 5. Configure Vercel and redeploy

1. In the Vercel Dashboard, open the Doodle Party project and go to **Settings > Environment Variables**.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` with the same project URL and public key used locally. Select the deployment environments that should use them.
3. Save the variables, then redeploy the project so the new values are included in the build.

The database migration and Realtime publication must be configured in Supabase as well; Vercel environment variables only connect the deployed app to that project.
