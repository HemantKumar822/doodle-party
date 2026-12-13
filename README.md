# 🎨 Doodle Party

A hand-drawn, real-time multiplayer drawing & guessing party game built with **Next.js 16**, **React 19**, **Supabase**, and **TypeScript**.

**Live Demo:** [doodle-party.vercel.app](https://doodle-party.vercel.app)

---

## Features

- **Three Game Modes:**
  - **Classic:** Standard drawing & guessing with progressive letter hints.
  - **Speed Draw:** 50% draw time, 1.5x points, no hints, and fast 5s round transitions.
  - **Relay:** The drawing baton passes 3x per turn across connected players with undo-history preservation.
- **Tactile Sketchbook Canvas:**
  - Pointer-event drawing with quadratic Bezier smoothing, single-tap dots, HiDPI scaling, and `4:3` aspect alignment.
  - 18-color curated palette, unified brush sizes, live cursor ring, tolerance flood fill, `Ctrl/Cmd+Z` undo/redo shortcuts, and **Save Doodle** PNG export.
- **Server-Side Fair Play & Realtime Sync:**
  - Guess validation, close-match detection (`"Close!"`), time-decay scoring, host migration (`promote_host`), and player kicks (`kick_player`) backed by Postgres RPCs.
  - Late-joiner canvas snapshot sync, incremental player state updates, and presence tracking.
- **Adaptive Multi-Screen UI & Procedural Audio:**
  - Fluid `100dvh` layout that adapts across phones (compact header + chat drawer), tablets (2-column studio), and desktops (3-column studio).
  - Built-in Web Audio synthesizer for background music and mode-specific sound effects, plus DiceBear avatars.

---

## Getting Started

### 1. Set Up Supabase & Environment Variables

See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for the step-by-step guide, or copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Apply the database migrations in order in your Supabase SQL Editor:
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_phase25_scoring_and_security.sql`

### 2. Install & Run Locally

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 3. Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Next.js dev server |
| `npm run build` | Build the production bundle |
| `npm run lint` | Run ESLint across the repository |
| `npx tsc --noEmit` | Run TypeScript type-checking |
| `npm test` | Run the Node unit test suite (`tests/`) |

---

## Project Structure

```text
app/
├── _components/    # UI primitives, modals, and game components (Canvas, Chat, Header, PlayerList)
├── _config/        # Centralized game limits, timers, scoring, and canvas constants
├── _contexts/      # Web Audio synthesizer & music/SFX context
├── _data/          # Curated word lists (Easy, Medium, Hard)
├── _hooks/         # Realtime room state & local player stats hooks
├── _lib/           # Canvas stroke/fill math, mode helpers, word selection, logger
├── _types/         # Shared TypeScript interfaces
├── room/[roomId]/  # Join, Lobby, Settings, Scoreboard, and Game views
├── design_system.ts
├── globals.css
├── layout.tsx
└── page.tsx        # Home (Create / Join party)
lib/
└── supabase.ts     # Shared Supabase client
supabase/
└── migrations/     # Idempotent Postgres schema, RLS, Realtime, and RPC migrations
tests/              # Unit tests for game logic, modes, scoring, and word selection
```

---

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19
- **Backend & Realtime:** Supabase (Postgres, Realtime Broadcast/Presence/Postgres Changes, Security-Definer RPCs)
- **Styling:** Tailwind CSS v4 + custom SVG rough-paper borders
- **Avatars:** DiceBear
- **Language:** TypeScript 5

---

## Deployment

Configured for [Vercel](https://vercel.com) with GitHub Actions CI (`.github/workflows/ci.yml`) on `main`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel Project Settings before deploying.
