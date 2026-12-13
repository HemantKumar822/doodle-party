-- =============================================================================
-- Doodle Party: Initial Database Schema, Realtime, RLS, and RPCs
-- Migration: 001_initial_schema.sql
--
-- Idempotent migration safe to run in a fresh or existing Supabase SQL Editor.
-- Covers:
--   1. Tables: rooms, players, guesses (with indexes, constraints, triggers)
--   2. Realtime: REPLICA IDENTITY FULL on players + supabase_realtime publication
--   3. Row Level Security (RLS): practical policies + documented tradeoffs
--   4. SECURITY DEFINER RPCs:
--        - increment_player_score(p_player_id uuid, p_points integer)
--        - kick_player(requester_player_id uuid, target_player_id uuid)
--        - promote_host(p_room_id uuid, p_new_host_id uuid)
--        - submit_guess(p_room_id uuid, p_player_id uuid, p_guess_text text)
-- =============================================================================

-- Uses built-in PostgreSQL 13+ gen_random_uuid() (no extension required).

-- =============================================================================
-- 1. TABLES & CONSTRAINTS
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1.1 rooms
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_code            text NOT NULL,
    host_player_id       uuid NULL,
    status               text NOT NULL DEFAULT 'waiting',
    current_round        integer NOT NULL DEFAULT 1,
    max_rounds           integer NOT NULL DEFAULT 3,
    current_drawer_index integer NOT NULL DEFAULT 0,
    current_word         text NULL,
    word_selected_at     timestamptz NULL,
    turn_ends_at         timestamptz NULL,
    settings             jsonb NOT NULL DEFAULT '{
        "max_players": 8,
        "draw_time": 120,
        "rounds": 3,
        "word_count": 3,
        "game_mode": "classic",
        "hints_enabled": false
    }'::jsonb,
    used_words           text[] NOT NULL DEFAULT '{}'::text[],
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT rooms_room_code_unique UNIQUE (room_code),
    CONSTRAINT rooms_room_code_format CHECK (char_length(btrim(room_code)) BETWEEN 1 AND 12 AND room_code = upper(room_code)),
    CONSTRAINT rooms_status_check CHECK (status IN ('waiting', 'playing', 'finished')),
    CONSTRAINT rooms_current_round_check CHECK (current_round >= 1),
    CONSTRAINT rooms_max_rounds_check CHECK (max_rounds BETWEEN 1 AND 20),
    CONSTRAINT rooms_current_drawer_index_check CHECK (current_drawer_index >= 0)
);

-- Defensive column additions if rooms pre-existed from an earlier prototype
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS host_player_id uuid NULL;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS used_words text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- -----------------------------------------------------------------------------
-- 1.2 players
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.players (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id      uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    display_name text NOT NULL,
    score        integer NOT NULL DEFAULT 0,
    is_host      boolean NOT NULL DEFAULT false,
    is_connected boolean NOT NULL DEFAULT true,
    is_spectator boolean NOT NULL DEFAULT false,
    turn_order   integer NULL,
    avatar       jsonb NULL DEFAULT '{"style": "adventurer", "seed": "default"}'::jsonb,
    joined_at    timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT players_display_name_length CHECK (char_length(btrim(display_name)) BETWEEN 2 AND 20),
    CONSTRAINT players_score_nonnegative CHECK (score >= 0),
    CONSTRAINT players_turn_order_nonnegative CHECK (turn_order IS NULL OR turn_order >= 0)
);

-- Link rooms.host_player_id -> players.id after both tables exist.
-- Note: rooms is inserted before the host player row, so host_player_id starts NULL
-- and is synced by trigger on host insert or updated atomically by promote_host().
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_rooms_host_player'
          AND conrelid = 'public.rooms'::regclass
    ) THEN
        ALTER TABLE public.rooms
            ADD CONSTRAINT fk_rooms_host_player
            FOREIGN KEY (host_player_id)
            REFERENCES public.players(id)
            ON DELETE SET NULL;
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 1.3 guesses
-- Canonical timestamp column is guessed_at (GameView.tsx is being unified to it).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guesses (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id        uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    player_id      uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    guess_text     text NOT NULL,
    is_correct     boolean NOT NULL DEFAULT false,
    points_awarded integer NOT NULL DEFAULT 0,
    guessed_at     timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT guesses_text_length CHECK (char_length(btrim(guess_text)) BETWEEN 1 AND 100),
    CONSTRAINT guesses_points_nonnegative CHECK (points_awarded >= 0)
);

ALTER TABLE public.guesses ADD COLUMN IF NOT EXISTS guessed_at timestamptz NOT NULL DEFAULT now();

-- =============================================================================
-- 2. INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_rooms_status
    ON public.rooms (status);

CREATE INDEX IF NOT EXISTS idx_players_room_id
    ON public.players (room_id);

CREATE INDEX IF NOT EXISTS idx_players_room_turn_order
    ON public.players (room_id, turn_order);

CREATE INDEX IF NOT EXISTS idx_guesses_room_guessed_at
    ON public.guesses (room_id, guessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_guesses_room_correct_turn
    ON public.guesses (room_id, guessed_at)
    WHERE is_correct = true;

CREATE INDEX IF NOT EXISTS idx_guesses_player_id
    ON public.guesses (player_id);

-- =============================================================================
-- 3. TRIGGERS
-- =============================================================================

-- Automatically bump rooms.updated_at on UPDATE
CREATE OR REPLACE FUNCTION public.set_rooms_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rooms_set_updated_at ON public.rooms;
CREATE TRIGGER trg_rooms_set_updated_at
    BEFORE UPDATE ON public.rooms
    FOR EACH ROW
    EXECUTE FUNCTION public.set_rooms_updated_at();

-- Automatically populate rooms.host_player_id when the initial host joins
CREATE OR REPLACE FUNCTION public.sync_room_host_on_player_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.is_host THEN
        UPDATE public.rooms
        SET host_player_id = NEW.id
        WHERE id = NEW.room_id
          AND host_player_id IS NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_players_sync_room_host ON public.players;
CREATE TRIGGER trg_players_sync_room_host
    AFTER INSERT ON public.players
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_room_host_on_player_insert();

-- =============================================================================
-- 4. REALTIME CONFIGURATION
-- =============================================================================

-- Required so Supabase Realtime DELETE events carry room_id for filtered
-- subscriptions: postgres_changes filter `room_id=eq.<uuid>` on players.
ALTER TABLE public.players REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'rooms'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'players'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.players;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'guesses'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.guesses;
        END IF;
    END IF;
END
$$;

-- =============================================================================
-- 5. ROW LEVEL SECURITY (RLS) & TRADEOFFS
-- =============================================================================
-- Architecture & Security Tradeoffs:
--   Doodle Party uses anonymous room-based play without Supabase Auth
--   (`auth.uid()` is NULL; all client requests run under the `anon` role).
--
--   What these policies + SECURITY DEFINER RPCs prevent:
--     1. Direct DELETE on `rooms` and UPDATE/DELETE on `guesses` are blocked.
--     2. Joining a room (`players` INSERT) enforces `score = 0` and blocks
--        joining an existing room with `is_host = true` (only the very first
--        player in an empty room can insert with `is_host = true`).
--     3. Room creation (`rooms` INSERT) enforces `status = 'waiting'` and
--        `current_round = 1`.
--     4. Guess submission (`guesses` INSERT) requires a valid non-spectator
--        player belonging to that room, non-negative points, and valid text.
--     5. Privileged mutations (`kick_player`, `promote_host`, `submit_guess`,
--        `increment_player_score`) are encapsulated in SECURITY DEFINER RPCs
--        with server-side invariant checks and row locking (`FOR UPDATE`).
--
--   Known remaining tradeoffs (until Supabase Anonymous Auth or signed room
--   tokens + full RPC migration for room state transitions are adopted):
--     - `rooms.current_word` is readable via `rooms` SELECT/Realtime because
--       the client reads `current_word` directly for drawer display and word
--       hints. Hardening path: move `current_word` to a private table/column
--       exposed only to the active drawer via RPC.
--     - `rooms` UPDATE and `players` UPDATE/DELETE remain open to `anon` so
--       existing client code (SettingsPanel, LobbyView startGame, GameView
--       nextTurn/resetGame/leaveRoom, and legacy useGameState host fallback)
--       continues to work without breaking compatibility. Once all client
--       mutations call RPCs (`promote_host`, `submit_guess`, etc.) and a
--       secret player token or Supabase Anonymous Auth (`auth.uid()`) is added,
--       direct UPDATE/DELETE on `rooms` and `players` should be revoked.
-- =============================================================================

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guesses ENABLE ROW LEVEL SECURITY;

-- Table grants for Supabase client roles
REVOKE ALL ON public.rooms FROM PUBLIC;
REVOKE ALL ON public.players FROM PUBLIC;
REVOKE ALL ON public.guesses FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON public.rooms TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.players TO anon, authenticated;
GRANT SELECT, INSERT ON public.guesses TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5.1 rooms policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS rooms_select_anon ON public.rooms;
CREATE POLICY rooms_select_anon
    ON public.rooms
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS rooms_insert_anon ON public.rooms;
CREATE POLICY rooms_insert_anon
    ON public.rooms
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        status = 'waiting'
        AND current_round = 1
        AND current_drawer_index = 0
        AND current_word IS NULL
    );

DROP POLICY IF EXISTS rooms_update_anon ON public.rooms;
CREATE POLICY rooms_update_anon
    ON public.rooms
    FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (
        status IN ('waiting', 'playing', 'finished')
        AND current_round >= 1
        AND current_drawer_index >= 0
    );

-- -----------------------------------------------------------------------------
-- 5.2 players policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS players_select_anon ON public.players;
CREATE POLICY players_select_anon
    ON public.players
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS players_insert_anon ON public.players;
CREATE POLICY players_insert_anon
    ON public.players
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        score = 0
        AND EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = players.room_id
        )
        AND (
            is_host = false
            OR NOT EXISTS (
                SELECT 1 FROM public.players existing
                WHERE existing.room_id = players.room_id
            )
        )
    );

DROP POLICY IF EXISTS players_update_anon ON public.players;
CREATE POLICY players_update_anon
    ON public.players
    FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (
        score >= 0
    );

DROP POLICY IF EXISTS players_delete_anon ON public.players;
CREATE POLICY players_delete_anon
    ON public.players
    FOR DELETE
    TO anon, authenticated
    USING (true);

-- -----------------------------------------------------------------------------
-- 5.3 guesses policies (append-only)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS guesses_select_anon ON public.guesses;
CREATE POLICY guesses_select_anon
    ON public.guesses
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS guesses_insert_anon ON public.guesses;
CREATE POLICY guesses_insert_anon
    ON public.guesses
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        points_awarded >= 0
        AND char_length(btrim(guess_text)) BETWEEN 1 AND 100
        AND EXISTS (
            SELECT 1
            FROM public.players p
            WHERE p.id = guesses.player_id
              AND p.room_id = guesses.room_id
              AND p.is_spectator = false
        )
    );

-- =============================================================================
-- 6. INTERNAL HELPERS & SECURITY DEFINER RPCs
-- =============================================================================

-- Pure PL/pgSQL Levenshtein distance (no external fuzzystrmatch dependency)
CREATE OR REPLACE FUNCTION public._levenshtein_distance(p_a text, p_b text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_a     text := COALESCE(p_a, '');
    v_b     text := COALESCE(p_b, '');
    v_len_a integer := char_length(v_a);
    v_len_b integer := char_length(v_b);
    v_prev  integer[];
    v_curr  integer[];
    v_i     integer;
    v_j     integer;
    v_cost  integer;
BEGIN
    IF v_a = v_b THEN
        RETURN 0;
    END IF;
    IF v_len_a = 0 THEN
        RETURN v_len_b;
    END IF;
    IF v_len_b = 0 THEN
        RETURN v_len_a;
    END IF;

    v_prev := ARRAY(SELECT generate_series(0, v_len_b));
    v_curr := array_fill(0, ARRAY[v_len_b + 1]);

    FOR v_i IN 1..v_len_a LOOP
        v_curr[1] := v_i;
        FOR v_j IN 1..v_len_b LOOP
            v_cost := CASE
                WHEN substr(v_a, v_i, 1) = substr(v_b, v_j, 1) THEN 0
                ELSE 1
            END;
            v_curr[v_j + 1] := LEAST(
                v_curr[v_j] + 1,
                v_prev[v_j + 1] + 1,
                v_prev[v_j] + v_cost
            );
        END LOOP;
        v_prev := v_curr;
    END LOOP;

    RETURN v_prev[v_len_b + 1];
END;
$$;

-- -----------------------------------------------------------------------------
-- 6.1 increment_player_score(p_player_id uuid, p_points integer)
-- Atomically increments a player's score with boundary guards.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_player_score(
    p_player_id uuid,
    p_points    integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_player_id IS NULL THEN
        RAISE EXCEPTION 'p_player_id cannot be null' USING ERRCODE = '22023';
    END IF;

    IF p_points IS NULL OR p_points < 0 OR p_points > 10000 THEN
        RAISE EXCEPTION 'p_points must be between 0 and 10000 (got %)', p_points USING ERRCODE = '22023';
    END IF;

    IF p_points = 0 THEN
        RETURN;
    END IF;

    UPDATE public.players
    SET score = score + p_points
    WHERE id = p_player_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Player % not found', p_player_id USING ERRCODE = 'P0002';
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6.2 kick_player(requester_player_id uuid, target_player_id uuid)
-- Verifies requester is is_host = true in the same room_id before deleting.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kick_player(
    requester_player_id uuid,
    target_player_id    uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_requester public.players%ROWTYPE;
    v_target    public.players%ROWTYPE;
BEGIN
    IF requester_player_id IS NULL OR target_player_id IS NULL THEN
        RAISE EXCEPTION 'Both requester_player_id and target_player_id are required' USING ERRCODE = '22023';
    END IF;

    IF requester_player_id = target_player_id THEN
        RAISE EXCEPTION 'Host cannot kick themselves' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_requester
    FROM public.players
    WHERE id = requester_player_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requester player % not found', requester_player_id USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_requester.is_host THEN
        RAISE EXCEPTION 'Only the room host can kick players' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_target
    FROM public.players
    WHERE id = target_player_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target player % not found', target_player_id USING ERRCODE = 'P0002';
    END IF;

    IF v_target.room_id <> v_requester.room_id THEN
        RAISE EXCEPTION 'Cannot kick a player from a different room' USING ERRCODE = '42501';
    END IF;

    IF v_target.is_host THEN
        RAISE EXCEPTION 'Cannot kick another host' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.players
    WHERE id = target_player_id
      AND room_id = v_requester.room_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6.3 promote_host(p_room_id uuid, p_new_host_id uuid)
-- Atomic host transfer: demotes old host, promotes new host, updates
-- rooms.host_player_id under a room row lock.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.promote_host(
    p_room_id     uuid,
    p_new_host_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_room_id   uuid;
    v_target_id uuid;
BEGIN
    IF p_room_id IS NULL OR p_new_host_id IS NULL THEN
        RAISE EXCEPTION 'p_room_id and p_new_host_id are required' USING ERRCODE = '22023';
    END IF;

    -- Lock the room row to serialize concurrent host migrations
    SELECT id INTO v_room_id
    FROM public.rooms
    WHERE id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room % not found', p_room_id USING ERRCODE = 'P0002';
    END IF;

    -- Verify candidate belongs to this room
    SELECT id INTO v_target_id
    FROM public.players
    WHERE id = p_new_host_id
      AND room_id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Player % not found in room %', p_new_host_id, p_room_id USING ERRCODE = 'P0002';
    END IF;

    -- Demote any existing host(s) in the room
    UPDATE public.players
    SET is_host = false
    WHERE room_id = p_room_id
      AND is_host = true
      AND id <> p_new_host_id;

    -- Promote the new host
    UPDATE public.players
    SET is_host = true
    WHERE id = p_new_host_id
      AND room_id = p_room_id;

    -- Keep rooms.host_player_id synchronized
    UPDATE public.rooms
    SET host_player_id = p_new_host_id,
        updated_at = now()
    WHERE id = p_room_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6.4 submit_guess(p_room_id uuid, p_player_id uuid, p_guess_text text)
-- Server-side word check, rank calculation, score award for guesser + drawer.
-- Returns JSONB: { is_correct, points_awarded, close_match }.
--
-- Note on drawer score: awards +50 points to the active drawer per correct
-- guess atomically inside this RPC. When GameView.tsx switches to submit_guess,
-- remove the client-side turn-end drawer increment_player_score call to avoid
-- double-awarding drawer points.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_guess(
    p_room_id    uuid,
    p_player_id  uuid,
    p_guess_text text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_room               public.rooms%ROWTYPE;
    v_player             public.players%ROWTYPE;
    v_base_drawer_id     uuid;
    v_active_drawer_id   uuid;
    v_trimmed_guess      text := btrim(COALESCE(p_guess_text, ''));
    v_guess_norm         text;
    v_target_norm        text;
    v_is_correct         boolean := false;
    v_close_match        boolean := false;
    v_points_awarded     integer := 0;
    v_drawer_bonus       integer := 50;
    v_seconds_elapsed    numeric;
    v_raw_points         numeric;
    v_prior_correct      integer := 0;
    v_guess_rank         integer;
    v_rank_multiplier    numeric;
    v_mode_multiplier    numeric;
    v_game_mode          text;
    v_draw_time          integer;
    v_segment_time       integer;
    v_relay_segment      integer;
    v_player_count       integer;
    v_effective_index    integer;
    v_edit_distance      integer;
    v_target_len         integer;
BEGIN
    IF p_room_id IS NULL OR p_player_id IS NULL THEN
        RAISE EXCEPTION 'p_room_id and p_player_id are required' USING ERRCODE = '22023';
    END IF;

    IF char_length(v_trimmed_guess) = 0 OR char_length(v_trimmed_guess) > 100 THEN
        RAISE EXCEPTION 'Guess must be between 1 and 100 characters' USING ERRCODE = '22023';
    END IF;

    -- Lock the room so rank calculation and duplicate-guess checks are race-free
    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room % not found', p_room_id USING ERRCODE = 'P0002';
    END IF;

    IF v_room.status <> 'playing' THEN
        RAISE EXCEPTION 'Room is not currently in playing state' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_player
    FROM public.players
    WHERE id = p_player_id
      AND room_id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Player % not found in room %', p_player_id, p_room_id USING ERRCODE = 'P0002';
    END IF;

    IF v_player.is_spectator THEN
        RAISE EXCEPTION 'Spectators cannot submit guesses' USING ERRCODE = '42501';
    END IF;

    -- Determine base drawer and active drawer (supporting classic, speed, and relay modes)
    v_game_mode := COALESCE(v_room.settings->>'game_mode', 'classic');

    SELECT id INTO v_base_drawer_id
    FROM public.players
    WHERE room_id = p_room_id
      AND turn_order = v_room.current_drawer_index
    ORDER BY joined_at ASC
    LIMIT 1;

    v_active_drawer_id := v_base_drawer_id;

    IF v_game_mode = 'relay' AND v_room.word_selected_at IS NOT NULL THEN
        v_draw_time := GREATEST(1, COALESCE((v_room.settings->>'draw_time')::integer, 120));
        v_segment_time := GREATEST(1, floor(v_draw_time / 3.0)::integer);
        v_seconds_elapsed := GREATEST(0, floor(EXTRACT(EPOCH FROM (now() - v_room.word_selected_at))));
        v_relay_segment := LEAST(floor(v_seconds_elapsed / v_segment_time)::integer, 2);

        SELECT count(*) INTO v_player_count
        FROM public.players
        WHERE room_id = p_room_id;

        IF v_player_count > 0 THEN
            v_effective_index := (v_room.current_drawer_index + v_relay_segment) % v_player_count;

            SELECT id INTO v_active_drawer_id
            FROM public.players
            WHERE room_id = p_room_id
              AND turn_order = v_effective_index
            ORDER BY joined_at ASC
            LIMIT 1;

            IF v_active_drawer_id IS NULL THEN
                SELECT id INTO v_active_drawer_id
                FROM public.players
                WHERE room_id = p_room_id
                ORDER BY COALESCE(turn_order, 0) ASC, joined_at ASC
                OFFSET (v_effective_index % v_player_count)
                LIMIT 1;
            END IF;
        END IF;
    END IF;

    -- Prevent the drawer (or relay word-picker) from guessing their own word
    IF p_player_id = v_active_drawer_id OR p_player_id = v_base_drawer_id THEN
        RAISE EXCEPTION 'The active drawer cannot submit guesses' USING ERRCODE = '42501';
    END IF;

    -- If no word is active yet or the turn timer has already expired, record as a plain chat message
    IF v_room.current_word IS NULL
       OR v_room.word_selected_at IS NULL
       OR (v_room.turn_ends_at IS NOT NULL AND now() > v_room.turn_ends_at)
    THEN
        INSERT INTO public.guesses (room_id, player_id, guess_text, is_correct, points_awarded, guessed_at)
        VALUES (p_room_id, p_player_id, v_trimmed_guess, false, 0, now());

        RETURN jsonb_build_object(
            'is_correct', false,
            'points_awarded', 0,
            'close_match', false
        );
    END IF;

    -- Idempotency: if player already guessed correctly this turn, do not double-award or insert duplicate
    IF EXISTS (
        SELECT 1
        FROM public.guesses g
        WHERE g.room_id = p_room_id
          AND g.player_id = p_player_id
          AND g.is_correct = true
          AND g.guessed_at >= v_room.word_selected_at
    ) THEN
        RETURN jsonb_build_object(
            'is_correct', true,
            'points_awarded', 0,
            'close_match', false
        );
    END IF;

    -- Normalize case and strip internal whitespace (mirrors isFuzzyMatch in app/_lib/gameUtils.ts)
    v_guess_norm := regexp_replace(lower(v_trimmed_guess), '\s+', '', 'g');
    v_target_norm := regexp_replace(lower(btrim(v_room.current_word)), '\s+', '', 'g');

    IF v_guess_norm = v_target_norm THEN
        v_is_correct := true;

        -- Time-decay scoring (BASE=1000, DECAY=12.5/s, MIN=100)
        v_seconds_elapsed := GREATEST(0, floor(EXTRACT(EPOCH FROM (now() - v_room.word_selected_at))));
        v_raw_points := GREATEST(100::numeric, 1000::numeric - (v_seconds_elapsed * 12.5));

        -- Rank multiplier based on prior correct guessers this turn
        SELECT count(DISTINCT g.player_id) INTO v_prior_correct
        FROM public.guesses g
        WHERE g.room_id = p_room_id
          AND g.is_correct = true
          AND g.guessed_at >= v_room.word_selected_at;

        v_guess_rank := v_prior_correct + 1;
        IF v_guess_rank = 1 THEN
            v_rank_multiplier := 1.0;
        ELSIF v_guess_rank = 2 THEN
            v_rank_multiplier := 0.75;
        ELSE
            v_rank_multiplier := 0.50;
        END IF;

        -- Mode multiplier (1.5x for speed mode)
        v_mode_multiplier := CASE WHEN v_game_mode = 'speed' THEN 1.5 ELSE 1.0 END;

        v_points_awarded := floor(round(v_raw_points * v_rank_multiplier) * v_mode_multiplier)::integer;

        -- Award guesser points
        UPDATE public.players
        SET score = score + v_points_awarded
        WHERE id = p_player_id
          AND room_id = p_room_id;

        -- Award drawer points (+50 per correct guess)
        IF v_active_drawer_id IS NOT NULL THEN
            UPDATE public.players
            SET score = score + v_drawer_bonus
            WHERE id = v_active_drawer_id
              AND room_id = p_room_id;
        END IF;
    ELSE
        -- Close-match hint check using Levenshtein distance
        v_target_len := char_length(v_target_norm);
        IF v_target_len >= 4 THEN
            v_edit_distance := public._levenshtein_distance(v_guess_norm, v_target_norm);
            IF (v_target_len > 5 AND v_edit_distance <= 2)
               OR (v_target_len BETWEEN 4 AND 5 AND v_edit_distance = 1)
            THEN
                v_close_match := true;
            END IF;
        END IF;
    END IF;

    INSERT INTO public.guesses (room_id, player_id, guess_text, is_correct, points_awarded, guessed_at)
    VALUES (p_room_id, p_player_id, v_trimmed_guess, v_is_correct, v_points_awarded, now());

    RETURN jsonb_build_object(
        'is_correct', v_is_correct,
        'points_awarded', v_points_awarded,
        'close_match', v_close_match
    );
END;
$$;

-- =============================================================================
-- 7. FUNCTION PERMISSIONS
-- =============================================================================

REVOKE ALL ON FUNCTION public.set_rooms_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_room_host_on_player_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION public._levenshtein_distance(text, text) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.increment_player_score(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kick_player(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promote_host(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_guess(uuid, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.increment_player_score(uuid, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kick_player(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_host(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_guess(uuid, uuid, text) TO anon, authenticated;
