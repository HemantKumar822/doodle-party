-- =============================================================================
-- Doodle Party: Phase 2.5 Scoring Normalization, Relay Filtering & RPC Security
-- Migration: 002_phase25_scoring_and_security.sql
--
-- Idempotent migration safe to apply on an existing project after 001_initial_schema.sql.
-- Changes:
--   1. Update public.submit_guess(uuid, uuid, text):
--        - Normalize time-decay scoring across effectiveDrawTime
--          (classic/relay: draw_time, speed: floor(draw_time * 0.5)), decaying
--          smoothly from 1000 down to 200 over the turn clock before rank
--          (1.0 / 0.75 / 0.50) and mode (1.5x speed) multipliers.
--        - Filter Relay mode drawer rotation to connected (is_connected = true),
--          non-spectator (is_spectator = false) players ordered by turn_order.
--   2. Revoke EXECUTE on unused public.increment_player_score(uuid, integer)
--      from PUBLIC, anon, and authenticated.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Update submit_guess(p_room_id uuid, p_player_id uuid, p_guess_text text)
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
    v_room                 public.rooms%ROWTYPE;
    v_player               public.players%ROWTYPE;
    v_base_drawer_id       uuid;
    v_active_drawer_id     uuid;
    v_trimmed_guess        text := btrim(COALESCE(p_guess_text, ''));
    v_guess_norm           text;
    v_target_norm          text;
    v_is_correct           boolean := false;
    v_close_match          boolean := false;
    v_points_awarded       integer := 0;
    v_drawer_bonus         integer := 50;
    v_seconds_elapsed      numeric;
    v_raw_points           numeric;
    v_prior_correct        integer := 0;
    v_guess_rank           integer;
    v_rank_multiplier      numeric;
    v_mode_multiplier      numeric;
    v_game_mode            text;
    v_draw_time            integer;
    v_effective_draw_time  integer;
    v_segment_time         integer;
    v_relay_segment        integer;
    v_eligible_ids         uuid[];
    v_eligible_orders      integer[];
    v_player_count         integer;
    v_base_pos             integer;
    v_effective_index      integer;
    v_edit_distance        integer;
    v_target_len           integer;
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

    -- Compute mode and effective draw time (classic/relay: draw_time, speed: floor(draw_time * 0.5))
    v_game_mode := COALESCE(v_room.settings->>'game_mode', 'classic');
    v_draw_time := GREATEST(1, COALESCE((v_room.settings->>'draw_time')::integer, 120));
    v_effective_draw_time := CASE
        WHEN v_game_mode = 'speed' THEN GREATEST(1, floor(v_draw_time * 0.5)::integer)
        ELSE v_draw_time
    END;

    -- Determine base drawer and active drawer (supporting classic, speed, and relay modes)
    SELECT id INTO v_base_drawer_id
    FROM public.players
    WHERE room_id = p_room_id
      AND turn_order = v_room.current_drawer_index
    ORDER BY is_connected DESC, is_spectator ASC, joined_at ASC
    LIMIT 1;

    v_active_drawer_id := v_base_drawer_id;

    IF v_game_mode = 'relay' AND v_room.word_selected_at IS NOT NULL THEN
        v_segment_time := GREATEST(1, floor(v_effective_draw_time / 3.0)::integer);
        v_seconds_elapsed := GREATEST(0, floor(EXTRACT(EPOCH FROM (now() - v_room.word_selected_at))));
        v_relay_segment := LEAST(floor(v_seconds_elapsed / v_segment_time)::integer, 2);

        SELECT
            array_agg(p.id ORDER BY COALESCE(p.turn_order, 0) ASC, p.joined_at ASC),
            array_agg(p.turn_order ORDER BY COALESCE(p.turn_order, 0) ASC, p.joined_at ASC)
        INTO v_eligible_ids, v_eligible_orders
        FROM public.players p
        WHERE p.room_id = p_room_id
          AND p.is_connected = true
          AND p.is_spectator = false;

        v_player_count := COALESCE(array_length(v_eligible_ids, 1), 0);

        IF v_player_count > 0 THEN
            v_base_pos := array_position(v_eligible_orders, v_room.current_drawer_index);
            IF v_base_pos IS NOT NULL THEN
                v_effective_index := (((v_base_pos - 1) + v_relay_segment) % v_player_count) + 1;
            ELSE
                v_effective_index := ((v_room.current_drawer_index + v_relay_segment) % v_player_count) + 1;
            END IF;

            v_active_drawer_id := v_eligible_ids[v_effective_index];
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

        -- Normalized time-decay scoring across effectiveDrawTime: 1000 down to 200
        v_seconds_elapsed := GREATEST(0, floor(EXTRACT(EPOCH FROM (now() - v_room.word_selected_at))));
        v_raw_points := GREATEST(
            200::numeric,
            1000::numeric - (800::numeric * LEAST(1::numeric, v_seconds_elapsed / v_effective_draw_time::numeric))
        );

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

REVOKE ALL ON FUNCTION public.submit_guess(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_guess(uuid, uuid, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Revoke EXECUTE on unused increment_player_score(uuid, integer)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regprocedure('public.increment_player_score(uuid, integer)') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.increment_player_score(uuid, integer) FROM PUBLIC, anon, authenticated;
    END IF;
END
$$;
