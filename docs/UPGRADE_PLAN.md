# Doodle Party — Upgrade & Stabilization Plan

> **Target Repo:** `HemantKumar822/doodle-party`  
> **Stack:** Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Supabase (Postgres + Realtime)  
> **Goal:** Revive the broken Supabase backend/realtime flows, close security & fairness gaps, and upgrade canvas feel & UI polish across three focused phases.

---

## 1. Action Needed From User

Before live deployment and end-to-end cloud verification can complete, we need:

1. **New Supabase Project Credentials:**
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - *(Once Sage publishes `SUPABASE_SETUP.md`, run the SQL schema/RLS/RPC script in the new Supabase SQL Editor, and enable Realtime on `rooms`, `players`, and `guesses`.)*
2. **Vercel Environment Variables:**
   - Update `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in **Vercel → Project Settings → Environment Variables** (Production & Preview) and redeploy after Phase 0/1 land.
   - *(Local dev uses `.env.local`, gitignored via `.env*`.)*

---

## 2. Team Ownership & Repo Governance

### File Ownership Matrix

| Teammate | Role | Owned Files / Areas |
| --- | --- | --- |
| **Nova** | Architecture & Review | `docs/UPGRADE_PLAN.md`, architecture/interface contracts, pre-merge code review against acceptance criteria |
| **Forge** | Backend & State Sync | `supabase/schema.sql` (new), `app/_types/game.ts`, `app/_hooks/useGameState.ts`, `app/room/[roomId]/JoinScreen.tsx`, `app/room/[roomId]/ScoreboardOverlay.tsx`, `app/room/[roomId]/GameView.tsx` (state, turns, RPC integration, word hiding, `used_words`) |
| **Pixel** | Canvas, UI & Audio | `app/_components/game/Canvas.tsx`, `app/_lib/gameLogic.ts`, `app/globals.css`, `app/design_system.ts`, `app/_contexts/AudioContext.tsx`, `app/room/[roomId]/LobbyView.tsx`, `app/page.tsx`, `app/_components/game/GameHeader.tsx`, `app/_components/ui/Toast.tsx` (new), floating reactions, Save Doodle PNG |
| **Kestrel** | DevOps & Security | `.gitignore`, `.env.example` (new), `.github/workflows/ci.yml` (new), RLS/RPC security audit, Vercel/Supabase env wiring |
| **Scout** | QA & Verification | `vitest.config.ts` (new), `app/_lib/__tests__/*.test.ts` (new), `package.json` test script, multi-tab & live verification gate |
| **Sage** | Docs & Content | `SUPABASE_SETUP.md` (new), `README.md`, `app/_data/words.ts` (curated word packs) |
| **Chief + Kestrel** | Release & Git | Final verification sign-off and push to `HemantKumar822/doodle-party` |

### Repo Governance & Merge Gate

1. **Branching:** Work on a feature branch (e.g. `feat/revive-and-upgrade`) and open a PR into `main` (or push to `main` only after all gates below pass).
2. **CI Gate (Kestrel):** GitHub Actions runs `npm run lint`, `npx tsc --noEmit`, `npm test`, and `npm run build` on every push/PR.
3. **Code Review Gate (Nova):** Every phase diff is reviewed for type safety, no duplicate state/effects, and exact adherence to acceptance criteria.
4. **QA Gate (Scout):** Unit tests pass + 2-tab live game test (join, draw, guess, scoreboard auto-advance, host migration, game over/replay) passes before push.

---

## 3. Phase 0 — Revive & Stabilize

**Objective:** Fix every runtime bug preventing a full multiplayer match from starting, scoring, migrating host, and advancing turns reliably.

### 3.1 `guesses` Timestamp Column Mismatch
- **Root Cause:** `app/_types/game.ts` (`Guess.guessed_at`) and `app/room/[roomId]/GameView.tsx` (L275, L327) use `guessed_at`, while `GameView.tsx` (L540, L605) queries `.gt('created_at', room.word_selected_at)`. One pair fails against the DB schema, breaking either guess rank/reload persistence or drawer points/early turn end.
- **Owner:** Forge
- **Changes:**
  - Define `guesses.guessed_at timestamptz NOT NULL DEFAULT now()` in `supabase/schema.sql`.
  - Update `GameView.tsx` L540 (`checkExistingGuess`) and L605 (`sendGuess`) from `'created_at'` to `'guessed_at'`.

### 3.2 `rawPlayers` Initialization Bug
- **Root Cause:** `app/_hooks/useGameState.ts` sets `players` in `fetchState()` (L38) while leaving `rawPlayers` (L86) initialized to `initialPlayers || []` (`[]` when omitted in `app/room/[roomId]/page.tsx` L30). Until a realtime event or presence sync triggers `refresh()`, `rawPlayers` stays empty—blocking host transfer (L149) and risking stale state.
- **Owner:** Forge
- **Changes:**
  - In `useGameState.ts` `fetchState()`, call `setRawPlayers(playersData || [])` so `rawPlayers` is populated immediately on mount.
  - Ensure the merge effect (`[rawPlayers, onlineIds]`) handles empty arrays cleanly (e.g. `setPlayers([])` if `rawPlayers` is emptied).

### 3.3 `turn_order` Collision on Join
- **Root Cause:** `app/room/[roomId]/JoinScreen.tsx` (L112–135, L149) sets `turnOrder = count || 0`. If any earlier player leaves or is kicked, `count` shrinks and the next joiner receives an existing `turn_order`, breaking drawer lookup (`p.turn_order === room.current_drawer_index`) and `nextTurn()`.
- **Owner:** Forge
- **Changes:**
  - Replace `count`-based assignment with `MAX(turn_order) + 1` (either via `join_room` Postgres RPC with `UNIQUE (room_id, turn_order)` or querying `.order('turn_order', { ascending: false }).limit(1).maybeSingle()`). Keep `count` check solely for `max_players` capacity and `count === 0` ended-party check.

### 3.4 Dual Host-Migration Race
- **Root Cause:** Both `useGameState.ts` (L148–220) and `GameView.tsx` (L231–250) run independent host-promotion `useEffect`s. `GameView.tsx` promotes without demoting the offline host and uses different fallback sorting (`|| 0` vs `?? 999`), creating "Two Kings" races.
- **Owner:** Forge
- **Changes:**
  - Remove the duplicate `HOST MIGRATION` `useEffect` from `GameView.tsx` (L231–250).
  - Centralize host election in `useGameState.ts` backed by a single atomic `claim_host(p_room_id uuid, p_player_id uuid)` SQL RPC (or single sequential demote+promote guarded by an in-flight ref).

### 3.5 `ScoreboardOverlay` Auto-Advance & Live Countdown
- **Root Cause:** `GameView.tsx` (L902) passes hardcoded `timeLeft={15}` to `ScoreboardOverlay.tsx`. Non-hosts see a frozen `"Waiting for host... (15s)"`, and an AFK host permanently stalls the match.
- **Owner:** Forge
- **Changes:**
  - Add a real countdown (e.g., 10s) inside `ScoreboardOverlay.tsx` synced to when the overlay opens (`showScoreboard`).
  - Display the live ticking countdown to all players; when it reaches `0`, if `isHost`, invoke `onContinue()` once (guarded by a ref so `nextTurn()` cannot fire twice).

### 3.6 `LobbyView` Start-Lock & Blocking Alerts
- **Root Cause:** `app/room/[roomId]/LobbyView.tsx` (L36–49) sets `setStarting(true)` before `supabase.from('rooms').update(...)` and never inspects `{ error }` or resets `starting` on failure, permanently disabling the button. `kickPlayer` (L75) and `copyLink` (L93) also call `alert()`.
- **Owner:** Pixel
- **Changes:**
  - Check `{ error }` in `startGame`: on error, reset `setStarting(false)` and show inline/toast feedback.
  - Replace `alert()` in `copyLink` and `kickPlayer` with non-blocking feedback (inline state in Phase 0, wired to sketchy `Toast` in Phase 2).

### 3.7 `app/page.tsx` Network Error Handling & Config Guard
- **Root Cause:** `app/page.tsx` `Join` handler (L247–275) lacks `try/catch/finally` around the Supabase room lookup—network failures leave `joining = true` forever. `createRoom` (L144) uses `alert()`. `lib/supabase.ts` assumes env vars exist at runtime.
- **Owner:** Pixel (UI) + Kestrel (env/`.gitignore`/`.env.example`)
- **Changes:**
  - Wrap `Join` lookup in `try/catch`, distinguish network errors from `'Party not found!'`, and reset `setJoining(false)` on any failure.
  - Replace `alert()` in `createRoom` with an inline `createError` banner (upgraded to `Toast` in Phase 2).
  - Add `.env.example`, ignore `.idea/` in `.gitignore`, and validate `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` gracefully in `lib/supabase.ts`.

### Phase 0 Acceptance Criteria
- [ ] A host can create a room, a second player joins (even after a player leaves/rejoins with no `turn_order` collision), and the game starts without locking UI on transient errors.
- [ ] Correct guesses record `guessed_at`, award guesser + drawer points, and auto-end the turn when all active guessers succeed.
- [ ] Closing the host tab promotes exactly one online host; closing the drawer tab skips/ends the turn after grace period.
- [ ] `ScoreboardOverlay` counts down live and auto-advances to the next turn/round/Game Over.

---

## 4. Phase 1 — Fair Play, Security & Sync

**Objective:** Eliminate client-side cheating vectors, honor all room settings, persist word history across turns, and sync mid-turn joiners.

### 4.1 Server-Authoritative `submit_guess` & Secret Word Isolation
- **Root Cause:**
  1. `GameView.tsx` (L591–630) checks `isFuzzyMatch(guess, room.current_word)` and computes/awards points purely on the client.
  2. `useGameState.ts` subscribes to `rooms` `select('*')`, broadcasting `current_word` in plaintext to every guesser's browser DevTools.
- **Owner:** Forge (SQL/RPC + `GameView.tsx` + `useGameState.ts`) + Kestrel (RLS audit)
- **Changes:**
  - **Schema/RLS (`supabase/schema.sql`):**
    - Store active secret word in `room_secrets (room_id uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, current_word text NOT NULL)` with RLS blocking direct `anon` `SELECT`.
    - On `rooms`, replace plaintext `current_word` during active play with `word_hint` (e.g., length/underscores + revealed letters like `"_ _ P _ _"`), and add `revealed_word text` populated *only* when the turn ends (`turn_ends_at <= now()`) for `ScoreboardOverlay`.
    - Add RPCs (`SECURITY DEFINER`):
      - `select_word(p_room_id uuid, p_player_id uuid, p_word text, p_draw_time int)`: verifies caller is current drawer, writes `room_secrets.current_word`, updates `rooms` (`word_hint`, `revealed_word = null`, `word_selected_at`, `turn_ends_at`, appends to `used_words`).
      - `get_drawer_word(p_room_id uuid, p_player_id uuid)`: returns `room_secrets.current_word` *only* if `p_player_id` is the active drawer (or relay drawer).
      - `submit_guess(p_room_id uuid, p_player_id uuid, p_guess_text text)`: checks player is active non-drawer non-spectator and hasn't already guessed this turn; compares normalized guess against `room_secrets.current_word`; computes points server-side using `word_selected_at`, rank, and `settings.game_mode`; inserts into `guesses`; atomically updates `players.score`; sets `turn_ends_at = now()` and `rooms.revealed_word` if all connected guessers succeeded; returns `{ is_correct, points_awarded, all_guessed }`.
      - `end_turn_reveal(p_room_id uuid)`: copies `room_secrets.current_word` to `rooms.revealed_word` and awards drawer bonus idempotently when `now() >= turn_ends_at`.
  - **Client (`GameView.tsx`, `GameHeader.tsx`):**
    - Drawer fetches own word via `get_drawer_word`; guessers render `room.word_hint` during play and `room.revealed_word` on `ScoreboardOverlay` or after guessing correctly.
    - Replace client-side `sendGuess` scoring/insert/RPC chain with a single `supabase.rpc('submit_guess', ...)` call.

### 4.2 Enforce `word_count` & `shouldShowHints`
- **Root Cause:**
  1. `GameView.tsx` (L440) passes hardcoded `3` instead of `room.settings?.word_count ?? DEFAULT_SETTINGS.word_count`, and `app/_lib/wordSelector.ts` (L81–98) ignores `wordCount` values `4` or `5`.
  2. `GameView.tsx` (L158) imports `shouldShowHints` from `app/_lib/gameModes.ts` but never calls it—so Speed mode (`showHints: false`) still reveals letters if `hints_enabled` is true. Furthermore, per-client `Math.random()` hints (L191) show different letters to different guessers.
- **Owner:** Forge (`GameView.tsx`) + Sage (`wordSelector.ts` / `words.ts`)
- **Changes:**
  - Update `getWordChoices(usedWords, wordCount)` in `wordSelector.ts` to always return `wordCount` unique words (supporting `2, 3, 4, 5` as offered in `SettingsPanel.tsx`).
  - Pass `room.settings?.word_count ?? DEFAULT_SETTINGS.word_count` in `GameView.tsx`.
  - Enforce `const allowHints = (room.settings?.hints_enabled ?? false) && shouldShowHints(gameMode);` in `GameView.tsx`.
  - Synchronize revealed hint indices/mask from host (or deterministic seeded/RPC update to `rooms.word_hint`) so all guessers see identical revealed letters.

### 4.3 `used_words` Persistence
- **Root Cause:** `GameView.tsx` (L63) keeps `usedWords` in local `useState`, resetting whenever the drawer rotates or page reloads.
- **Owner:** Forge
- **Changes:**
  - Add `used_words text[] NOT NULL DEFAULT '{}'` to `rooms` (`app/_types/game.ts` + SQL).
  - Read `new Set(room.used_words ?? [])` when generating choices in `GameView.tsx`, append selected word via `select_word` RPC, and clear `used_words = '{}'` on `startGame` / `resetGame`.

### 4.4 Late-Joiner & Reconnect Canvas Snapshot Sync
- **Root Cause:** `Canvas.tsx` only broadcasts live incremental strokes and undo/redo `snapshot` payloads; spectators or refreshed players entering mid-turn see an empty canvas.
- **Owner:** Pixel (`Canvas.tsx`) + Forge (`GameView.tsx` if turn state needed)
- **Changes:**
  - On non-drawer mount while `wordSelectedAt` is active, broadcast `{ tool: 'request_snapshot', requesterId: currentPlayerId }` on `room_draw:${roomId}`.
  - Active drawer responds (debounced, max once per 500ms) with `{ tool: 'snapshot', dataUrl: canvas.toDataURL('image/png', 0.8), targetId }` so late joiners catch up immediately without disrupting other viewers.

### Phase 1 Acceptance Criteria
- [ ] Network tab / Postgres `rooms` subscription never exposes `current_word` to non-drawers while a turn is active.
- [ ] Guesses are validated and scored exclusively by `submit_guess` RPC; tampering with client code cannot forge points or leak the word.
- [ ] Selecting `word_count` = 2, 3, 4, or 5 in `SettingsPanel` presents that exact number of choices; Speed mode never reveals letter hints.
- [ ] Words do not repeat across turns within the same room session; late-joining spectators see the in-progress drawing within ~1s.

---

## 5. Phase 2 — Canvas Craft, Audio & UI Juice

**Objective:** Make drawing responsive and crisp on desktop/mobile/stylus, fix visual rough-edge warping, and add party polish.

### 5.1 Unified Pointer Events & `setPointerCapture`
- **Owner:** Pixel (`Canvas.tsx`, `app/_lib/gameLogic.ts`)
- **Changes:**
  - Replace `onMouse*` + `onTouch*` handlers in `Canvas.tsx` (L430–436) with `onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerCancel`.
  - Call `e.currentTarget.setPointerCapture(e.pointerId)` on pointer down (and release on up/cancel), filter `!e.isPrimary`, and update `getCanvasPoint(e: React.PointerEvent, ...)` in `gameLogic.ts`. Strokes no longer break when dragging past canvas edges.

### 5.2 4:3 Desktop Aspect Fix & HiDPI Scaling
- **Root Cause:** `GameView.tsx` (L867–868) passes `width={800} height={800}` into `Canvas.tsx` while the wrapper uses `aspect-square md:aspect-[4/3]` (L373)—stretching pixels horizontally on desktop and misaligning cursor vs ink. Backing canvas ignores `devicePixelRatio`.
- **Owner:** Pixel (`Canvas.tsx`, `GameView.tsx`)
- **Changes:**
  - Standardize logical dimensions to `800×600` (`4:3`) and use consistent `aspect-[4/3]` container geometry across mobile & desktop so normalized `(0..1)` strokes never warp between devices.
  - Scale physical `<canvas>` backing store by `dpr = Math.min(window.devicePixelRatio || 1, 2)` and apply `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` for crisp strokes (keeping `floodFill` operating on a clean logical/physical buffer without coordinate drift).

### 5.3 Single-Tap Dots & Quadratic Bezier Smoothing
- **Owner:** Pixel (`Canvas.tsx`, `app/_lib/gameLogic.ts`)
- **Changes:**
  - In `handleStart` and `drawStroke` (`gameLogic.ts` L34), render `points.length === 1` as a filled circle (`ctx.arc(x, y, thickness / 2, 0, Math.PI * 2); ctx.fill()`) instead of returning early.
  - Replace jagged `ctx.lineTo` loops in `drawStroke` and local drawing with quadratic Bezier midpoint curves (`ctx.quadraticCurveTo`).

### 5.4 Tolerance-Based Flood Fill
- **Root Cause:** `floodFill` (`gameLogic.ts` L96–103) uses strict RGBA equality, leaving anti-aliased halos around pen strokes.
- **Owner:** Pixel (`app/_lib/gameLogic.ts`)
- **Changes:**
  - Add Euclidean/Manhattan RGB tolerance (e.g., `tolerance = 32`) plus a `Uint8Array(width * height)` visited mask to guarantee O(N) termination and clean edges without halos.

### 5.5 Expanded 18–20 Color Palette & Keyboard Shortcuts (`Ctrl+Z` / `Ctrl+Y`)
- **Owner:** Pixel (`app/design_system.ts`, `Canvas.tsx`)
- **Changes:**
  - Expand `COLORS.palette` in `design_system.ts` from 9 to 18–20 curated colors (adding grays, skin/warm tones, pastels, teal, lime, magenta, navy) and update the desktop/mobile palette grids in `Canvas.tsx`.
  - Add `window` `keydown` handler (when `isDrawer` and not typing in an input) for `Ctrl/Cmd+Z` (undo) and `Ctrl/Cmd+Y` / `Ctrl/Cmd+Shift+Z` (redo).

### 5.6 Live Brush Cursor
- **Owner:** Pixel (`Canvas.tsx`)
- **Changes:**
  - Track pointer hover position over the canvas when `isDrawer` with `pen` or `eraser`, rendering a `pointer-events-none` circular cursor preview scaled to `thickness` and colored to match `color` (or high-contrast outline for `eraser`), replacing static `cursor-crosshair`.

### 5.7 Sketchy Toasts & `.sketchy-border` Text-Warp Fix
- **Owner:** Pixel (`app/globals.css`, `app/_components/ui/Toast.tsx`, `app/layout.tsx`, `app/page.tsx`, `LobbyView.tsx`)
- **Changes:**
  - **`.sketchy-border` fix (`globals.css`):** Move `filter: url(#rough-paper)` off the container onto a `::before` pseudo-element (`pointer-events: none; inset: -3px; border: 3px solid var(--sketch-dark); border-radius: inherit;`) so borders stay hand-drawn while child typography, avatars, and buttons stay sharp.
  - **Toast system:** Create `ToastProvider` / `useToast` (`Z_INDEX.toast`) with sketchy styling (`success`, `error`, `info`) and remove all `window.alert()` calls from `app/page.tsx` and `LobbyView.tsx`.

### 5.8 Web Audio Arpeggios, Floating Emoji Reactions & Save Doodle PNG
- **Owner:** Pixel (`AudioContext.tsx`, `Canvas.tsx`, `GameView.tsx`)
- **Changes:**
  - **Web Audio arpeggios (`AudioContext.tsx`):** Upgrade `playSound` from single tones to short scheduled multi-note envelopes (rising major arpeggio for `correct`, falling interval for `wrong`, chime for `yourTurn`, chord for `turnEnd`).
  - **Floating emoji reactions:** Add a compact reaction bar (`👏`, `😂`, `😮`, `🔥`, `❤️`) for non-drawers broadcasting on `room_reactions:${roomId}` (rate-limited via `RateLimiter` in `gameUtils.ts`) with floating upward CSS animations over the canvas.
  - **Save Doodle PNG:** Add a download button on `Canvas.tsx` that exports the current canvas composited on `COLORS.paper` as `doodle-party-${roomId}.png`.

### Phase 2 Acceptance Criteria
- [ ] Pen drags stay smooth past canvas borders, single clicks/taps draw dots, flood fill leaves no white halos, and desktop 4:3 drawing matches cursor position 1:1.
- [ ] `.sketchy-border` cards render crisp readable text with rough borders; zero `alert()` dialogs remain.
- [ ] `Ctrl+Z` / `Ctrl+Y` undo/redo works cleanly; Save Doodle downloads a valid non-transparent PNG; emoji reactions float across connected clients.

---

## 6. Cross-Cutting Deliverables (CI, Tests, Docs)

- **Kestrel:**
  - `.gitignore`: Add `.idea/` (currently untracked in git status) and verify `.env*` coverage.
  - `.env.example`: Document `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
  - `.github/workflows/ci.yml`: Node 20 CI workflow running `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` (using placeholder env vars for Next.js build if needed).
- **Scout:**
  - Add `vitest` + `@testing-library/react` (or unit suite) covering `gameUtils.ts`, `gameModes.ts`, `wordSelector.ts`, and `gameLogic.ts` (`floodFill` tolerance, `drawStroke` single-point & Bezier).
  - Execute 2-tab live playthrough verification gate prior to release push.
- **Sage:**
  - `SUPABASE_SETUP.md`: Step-by-step new project setup, SQL execution (`supabase/schema.sql`), Realtime table toggles, and Vercel env setup.
  - `README.md`: Updated architecture, local env setup, game modes, and testing commands.
  - `app/_data/words.ts`: Audit/expand curated word packs (remove duplicates—e.g. `"fish"`, `"chicken"`, `"stomach"` currently appear twice in `WORDS_EASY`).
