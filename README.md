# 🎨 Doodle Party

A hand-drawn multiplayer drawing & guessing game built with Next.js, Supabase, and TypeScript.

## Features

- 🎨 **Classic Mode** - Standard drawing & guessing
- ⚡ **Speed Mode** - 50% draw time, 1.5x points, no hints
- 🔄 **Relay Mode** - Drawer rotates 3x during each turn
- 🎵 Background music & sound effects
- 📱 Mobile-responsive design
- 🎭 DiceBear avatar system

## Getting Started

Set up the Supabase project and environment variables first: see [Supabase setup](SUPABASE_SETUP.md).

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

## Architecture

- The Next.js browser app uses the shared Supabase client in `lib/supabase.ts` to read and update game data directly.
- The app expects `rooms`, `players`, and `guesses` tables and the `increment_player_score` database function.
- Supabase Realtime Postgres Changes keep room, player, and guess state current; Realtime Broadcast carries drawing strokes, and Presence tracks connected players.
- `supabase/migrations/001_initial_schema.sql` creates the database schema, security policies, and game functions for a fresh project.

## Folder Structure

```
app/
├── _components/    # UI components
├── _contexts/      # React contexts (Audio)
├── _data/          # Word lists
├── _hooks/         # Custom hooks
├── _lib/           # Utilities & game logic
├── _types/         # TypeScript types
├── room/           # Game room route
├── design_system.ts
├── page.tsx        # Home page
└── layout.tsx
```

## Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Backend**: Supabase (Realtime + Postgres)
- **Styling**: Tailwind CSS
- **Avatars**: DiceBear
- **Language**: TypeScript

## Deploy

Deploy on [Vercel](https://vercel.com) with Supabase integration.
