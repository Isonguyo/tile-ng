BEGIN;

-- Add session attribution so anonymous and signed-in impressions/views can be
-- deduplicated without storing IP addresses or accepting a client-supplied user id.
ALTER TABLE public.listing_events
  ADD COLUMN IF NOT EXISTS session_id uuid;
ALTER TABLE public.artisan_events
  ADD COLUMN IF NOT EXISTS session_id uuid;

DO $migration$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.listing_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.listing_events DROP CONSTRAINT %I', item.conname);
  END LOOP;

  FOR item IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.artisan_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.artisan_events DROP CONSTRAINT %I', item.conname);
  END LOOP;
END;
$migration$;

ALTER TABLE public.listing_events
  ADD CONSTRAINT listing_events_event_type_check
  CHECK (event_type IN ('impression', 'click', 'view', 'save', 'chat', 'whatsapp', 'phone', 'share'));

-- Keep legacy rows readable while new artisan events use the current names.
ALTER TABLE public.artisan_events
  ADD CONSTRAINT artisan_events_event_type_check
  CHECK (event_type IN ('impression', 'profile_view', 'save', 'whatsapp', 'phone', 'share', 'contact_click', 'call'));

CREATE INDEX IF NOT EXISTS listing_events_target_type_created_idx
  ON public.listing_events (listing_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS listing_events_session_recent_idx
  ON public.listing_events (listing_id, event_type, session_id, created_at DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS artisan_events_target_type_created_idx
  ON public.artisan_events (artisan_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS artisan_events_session_recent_idx
  ON public.artisan_events (artisan_id, event_type, session_id, created_at DESC)
  WHERE session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.shop_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id uuid,
  event_type text NOT NULL CHECK (event_type IN ('visit', 'product_click', 'whatsapp', 'phone', 'share')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_events_target_type_created_idx
  ON public.shop_events (shop_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS shop_events_session_recent_idx
  ON public.shop_events (shop_id, event_type, session_id, created_at DESC)
  WHERE session_id IS NOT NULL;

-- The deployed moderation guard requires the caller to own a listing for any
-- UPDATE. Permit only analytics-counter-only changes while this transaction-
-- local flag is set by the trusted analytics counter trigger or backfill.
-- All other updates continue through the existing moderation checks.
DO $migration$
BEGIN
  IF to_regprocedure('private.prevent_listing_moderation_escalation()') IS NOT NULL THEN
    EXECUTE $definition$
      CREATE OR REPLACE FUNCTION private.prevent_listing_moderation_escalation()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public
      AS $function$
      DECLARE
        _pin_rpc boolean := COALESCE(current_setting('tile.shop_pin_rpc', true), '') = 'on';
        _content_changed boolean;
      BEGIN
        IF COALESCE(current_setting('tile.analytics_counter_update', true), '') = 'on'
           AND (NEW.views_count IS DISTINCT FROM OLD.views_count
                OR NEW.clicks_count IS DISTINCT FROM OLD.clicks_count)
           AND (to_jsonb(NEW) - 'views_count' - 'clicks_count')
                 IS NOT DISTINCT FROM
               (to_jsonb(OLD) - 'views_count' - 'clicks_count') THEN
          RETURN NEW;
        END IF;

        IF public.has_role(auth.uid(), 'admin') THEN
          RETURN NEW;
        END IF;

        IF auth.uid() IS NULL OR auth.uid() <> OLD.user_id THEN
          RAISE EXCEPTION 'Not authorized to modify this listing';
        END IF;

        IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
          RAISE EXCEPTION 'Listing ownership cannot be changed';
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status
           OR NEW.is_promoted IS DISTINCT FROM OLD.is_promoted
           OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
           OR NEW.is_prelaunch IS DISTINCT FROM OLD.is_prelaunch
           OR NEW.promotion_type IS DISTINCT FROM OLD.promotion_type
           OR NEW.promotion_started_at IS DISTINCT FROM OLD.promotion_started_at
           OR NEW.promotion_expires_at IS DISTINCT FROM OLD.promotion_expires_at THEN
          RAISE EXCEPTION 'Listing approval and promotion fields can only be changed by Tile';
        END IF;

        IF NEW.shop_pinned_at IS DISTINCT FROM OLD.shop_pinned_at AND NOT _pin_rpc THEN
          RAISE EXCEPTION 'Use the shop pin control to pin or unpin this product';
        END IF;

        _content_changed :=
             NEW.type IS DISTINCT FROM OLD.type
          OR NEW.category IS DISTINCT FROM OLD.category
          OR NEW.title IS DISTINCT FROM OLD.title
          OR NEW.description IS DISTINCT FROM OLD.description
          OR NEW.price IS DISTINCT FROM OLD.price
          OR NEW.condition IS DISTINCT FROM OLD.condition
          OR NEW.brand IS DISTINCT FROM OLD.brand
          OR NEW.location IS DISTINCT FROM OLD.location
          OR NEW.phone IS DISTINCT FROM OLD.phone
          OR NEW.images IS DISTINCT FROM OLD.images;

        IF _content_changed THEN
          NEW.status := 'pending';
          NEW.is_prelaunch := true;
          NEW.rejection_reason := NULL;
          NEW.shop_pinned_at := NULL;
        END IF;

        RETURN NEW;
      END;
      $function$;
    $definition$;
  END IF;
END;
$migration$;

-- Remove identifiable owner activity left by earlier tracking and make the
-- denormalized listing counters agree with the event log before new events use
-- the counter trigger below.
DELETE FROM public.listing_events e
USING public.listings l
WHERE l.id = e.listing_id
  AND e.user_id = l.user_id;

DELETE FROM public.artisan_events e
WHERE e.user_id = e.artisan_id;

DO $migration$
DECLARE
  _previous_counter_flag text := current_setting('tile.analytics_counter_update', true);
BEGIN
  PERFORM set_config('tile.analytics_counter_update', 'on', true);

  WITH event_counts AS (
    SELECT
      l0.id AS listing_id,
      count(e.id) FILTER (WHERE e.event_type = 'view')::integer AS views,
      count(e.id) FILTER (WHERE e.event_type = 'click')::integer AS clicks
    FROM public.listings l0
    LEFT JOIN public.listing_events e ON e.listing_id = l0.id
    GROUP BY l0.id
  )
  UPDATE public.listings l
  SET views_count = c.views,
      clicks_count = c.clicks
  FROM event_counts c
  WHERE c.listing_id = l.id
    AND (l.views_count IS DISTINCT FROM c.views OR l.clicks_count IS DISTINCT FROM c.clicks);

  PERFORM set_config('tile.analytics_counter_update', COALESCE(_previous_counter_flag, ''), true);
END;
$migration$;

ALTER TABLE public.shop_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Shop owners can view shop analytics" ON public.shop_events;
CREATE POLICY "Shop owners can view shop analytics"
  ON public.shop_events FOR SELECT TO authenticated
  USING (shop_id = auth.uid());

-- Events may only be inserted through SECURITY DEFINER tracking RPCs. This
-- prevents callers from bypassing owner checks or forging timestamps/user ids.
REVOKE INSERT ON public.listing_events FROM PUBLIC, anon, authenticated;
REVOKE INSERT ON public.artisan_events FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Anyone can insert listing events" ON public.listing_events;
DROP POLICY IF EXISTS "Anyone can insert artisan events" ON public.artisan_events;
REVOKE ALL ON public.shop_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shop_events TO authenticated;
GRANT ALL ON public.shop_events TO service_role;

CREATE OR REPLACE FUNCTION public.sync_listing_event_counters()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  _previous_counter_flag text := current_setting('tile.analytics_counter_update', true);
BEGIN
  IF NEW.event_type NOT IN ('view', 'click') THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('tile.analytics_counter_update', 'on', true);

  IF NEW.event_type = 'view' THEN
    UPDATE public.listings
       SET views_count = COALESCE(views_count, 0) + 1
     WHERE id = NEW.listing_id;
  ELSIF NEW.event_type = 'click' THEN
    UPDATE public.listings
       SET clicks_count = COALESCE(clicks_count, 0) + 1
     WHERE id = NEW.listing_id;
  END IF;

  PERFORM set_config('tile.analytics_counter_update', COALESCE(_previous_counter_flag, ''), true);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS listing_events_sync_counters ON public.listing_events;
CREATE TRIGGER listing_events_sync_counters
AFTER INSERT ON public.listing_events
FOR EACH ROW EXECUTE FUNCTION public.sync_listing_event_counters();

DROP FUNCTION IF EXISTS public.track_listing_event(uuid, text);
DROP FUNCTION IF EXISTS public.track_listing_event(uuid, text, uuid);
CREATE FUNCTION public.track_listing_event(
  p_listing_id uuid,
  p_event_type text,
  p_session_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  _event_type text := lower(btrim(COALESCE(p_event_type, '')));
  _user_id uuid := auth.uid();
  _owner_id uuid;
BEGIN
  IF p_listing_id IS NULL
     OR _event_type NOT IN ('impression', 'click', 'view', 'save', 'chat', 'whatsapp', 'phone', 'share') THEN
    RETURN;
  END IF;

  IF _user_id IS NULL AND p_session_id IS NULL THEN
    RETURN;
  END IF;

  SELECT l.user_id INTO _owner_id
  FROM public.listings l
  WHERE l.id = p_listing_id
    AND l.status = 'approved'
    AND (l.expires_at IS NULL OR l.expires_at > now())
    AND COALESCE(l.is_prelaunch, false) = false
    AND public.is_marketplace_launched();

  IF _owner_id IS NULL OR _owner_id = _user_id THEN
    RETURN;
  END IF;

  IF _event_type IN ('impression', 'view') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      p_listing_id::text || ':' || _event_type || ':' || COALESCE(_user_id::text, p_session_id::text),
      0
    ));

    IF EXISTS (
      SELECT 1
      FROM public.listing_events e
      WHERE e.listing_id = p_listing_id
        AND e.event_type = _event_type
        AND e.created_at >= now() - interval '30 minutes'
        AND (
          (_user_id IS NOT NULL AND e.user_id = _user_id)
          OR (p_session_id IS NOT NULL AND e.session_id = p_session_id)
        )
    ) THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.listing_events (listing_id, user_id, session_id, event_type)
  VALUES (p_listing_id, _user_id, p_session_id, _event_type);
END;
$function$;

CREATE OR REPLACE FUNCTION public.track_listing_view(_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.track_listing_event(_id, 'view', NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.track_listing_click(_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.track_listing_event(_id, 'click', NULL);
END;
$function$;

DROP FUNCTION IF EXISTS public.track_shop_event(uuid, text, uuid);
CREATE FUNCTION public.track_shop_event(
  p_shop_id uuid,
  p_event_type text,
  p_session_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  _event_type text := lower(btrim(COALESCE(p_event_type, '')));
  _user_id uuid := auth.uid();
BEGIN
  IF p_shop_id IS NULL
     OR _event_type NOT IN ('visit', 'product_click', 'whatsapp', 'phone', 'share')
     OR (_user_id IS NULL AND p_session_id IS NULL) THEN
    RETURN;
  END IF;

  IF _user_id = p_shop_id OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_shop_id
      AND p.shop_status = 'approved'
      AND p.shop_slug IS NOT NULL
      AND public.is_marketplace_launched()
  ) THEN
    RETURN;
  END IF;

  IF _event_type = 'visit' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      p_shop_id::text || ':' || _event_type || ':' || COALESCE(_user_id::text, p_session_id::text),
      0
    ));

    IF EXISTS (
      SELECT 1
      FROM public.shop_events e
      WHERE e.shop_id = p_shop_id
        AND e.event_type = _event_type
        AND e.created_at >= now() - interval '30 minutes'
        AND (
          (_user_id IS NOT NULL AND e.user_id = _user_id)
          OR (p_session_id IS NOT NULL AND e.session_id = p_session_id)
        )
    ) THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.shop_events (shop_id, user_id, session_id, event_type)
  VALUES (p_shop_id, _user_id, p_session_id, _event_type);
END;
$function$;

DROP FUNCTION IF EXISTS public.track_artisan_event(uuid, text);
DROP FUNCTION IF EXISTS public.track_artisan_event(uuid, text, uuid);
CREATE FUNCTION public.track_artisan_event(
  p_artisan_id uuid,
  p_event_type text,
  p_session_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  _event_type text := lower(btrim(COALESCE(p_event_type, '')));
  _user_id uuid := auth.uid();
BEGIN
  IF p_artisan_id IS NULL
     OR _event_type NOT IN ('profile_view', 'contact_click', 'whatsapp', 'call', 'share')
     OR (_user_id IS NULL AND p_session_id IS NULL) THEN
    RETURN;
  END IF;

  IF _user_id = p_artisan_id OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_artisan_id
      AND p.is_artisan IS TRUE
      AND p.artisan_status = 'approved'
      AND COALESCE(p.is_prelaunch, false) = false
      AND public.is_marketplace_launched()
  ) THEN
    RETURN;
  END IF;

  IF _event_type = 'profile_view' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      p_artisan_id::text || ':' || _event_type || ':' || COALESCE(_user_id::text, p_session_id::text),
      0
    ));

    IF EXISTS (
      SELECT 1
      FROM public.artisan_events e
      WHERE e.artisan_id = p_artisan_id
        AND e.event_type = _event_type
        AND e.created_at >= now() - interval '30 minutes'
        AND (
          (_user_id IS NOT NULL AND e.user_id = _user_id)
          OR (p_session_id IS NOT NULL AND e.session_id = p_session_id)
        )
    ) THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.artisan_events (artisan_id, user_id, session_id, event_type)
  VALUES (p_artisan_id, _user_id, p_session_id, _event_type);
END;
$function$;

REVOKE ALL ON FUNCTION public.track_listing_event(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_shop_event(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_artisan_event(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_listing_event(uuid, text, uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_shop_event(uuid, text, uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_artisan_event(uuid, text, uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.track_listing_view(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_listing_click(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_listing_view(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_listing_click(uuid) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.owner_listing_stats_v2(uuid);
CREATE FUNCTION public.owner_listing_stats_v2(p_listing_id uuid)
RETURNS TABLE(
  impressions bigint,
  views bigint,
  clicks bigint,
  saves bigint,
  chats bigint,
  phone_clicks bigint,
  whatsapp_clicks bigint,
  shares bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT
    count(*) FILTER (WHERE e.event_type = 'impression'),
    count(*) FILTER (WHERE e.event_type = 'view'),
    count(*) FILTER (WHERE e.event_type = 'click'),
    count(*) FILTER (WHERE e.event_type = 'save'),
    count(*) FILTER (WHERE e.event_type = 'chat'),
    count(*) FILTER (WHERE e.event_type = 'phone'),
    count(*) FILTER (WHERE e.event_type = 'whatsapp'),
    count(*) FILTER (WHERE e.event_type = 'share')
  FROM public.listing_events e
  WHERE e.listing_id = p_listing_id
    AND EXISTS (
      SELECT 1
      FROM public.listings l
      WHERE l.id = p_listing_id
        AND (l.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
    );
$function$;
REVOKE ALL ON FUNCTION public.owner_listing_stats_v2(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_listing_stats_v2(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_vendor_analytics(_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _tier public.sub_tier;
  _days_clamped integer;
  _since timestamptz;
  _summary jsonb := '{}'::jsonb;
  _events jsonb := '{}'::jsonb;
  _shop_events jsonb := '{}'::jsonb;
  _artisan_events jsonb := '{}'::jsonb;
  _top jsonb := '[]'::jsonb;
  _performance jsonb := '[]'::jsonb;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  _tier := public.tile_user_effective_tier(_uid);
  _days_clamped := CASE WHEN _days IN (7, 30, 90) THEN _days ELSE 30 END;
  _since := now() - make_interval(days => _days_clamped);

  SELECT jsonb_build_object(
    'live_listings', count(*) FILTER (WHERE l.status = 'approved' AND (l.expires_at IS NULL OR l.expires_at > now())),
    'total_views', COALESCE(sum(l.views_count), 0),
    'total_clicks', COALESCE(sum(l.clicks_count), 0),
    'total_favorites', COALESCE((
      SELECT count(*)
      FROM public.favorites f
      JOIN public.listings fl ON fl.id = f.listing_id
      WHERE fl.user_id = _uid
    ), 0),
    'active_top_ads', count(*) FILTER (
      WHERE l.is_promoted
        AND l.status = 'approved'
        AND (l.expires_at IS NULL OR l.expires_at > now())
        AND (l.promotion_expires_at IS NULL OR l.promotion_expires_at > now())
    )
  )
  INTO _summary
  FROM public.listings l
  WHERE l.user_id = _uid;

  SELECT jsonb_build_object(
    'views', count(*) FILTER (WHERE e.event_type = 'view'),
    'clicks', count(*) FILTER (WHERE e.event_type = 'click'),
    'impressions', count(*) FILTER (WHERE e.event_type = 'impression'),
    'ctr', CASE
      WHEN count(*) FILTER (WHERE e.event_type = 'impression') > 0
      THEN round(
        100.0 * count(*) FILTER (WHERE e.event_type = 'click')
        / count(*) FILTER (WHERE e.event_type = 'impression'), 2
      )
      ELSE 0
    END,
    'saves', count(*) FILTER (WHERE e.event_type = 'save'),
    'chats', count(*) FILTER (WHERE e.event_type = 'chat'),
    'whatsapp', count(*) FILTER (WHERE e.event_type = 'whatsapp'),
    'phone', count(*) FILTER (WHERE e.event_type = 'phone'),
    'shares', count(*) FILTER (WHERE e.event_type = 'share')
  )
  INTO _events
  FROM public.listing_events e
  JOIN public.listings l ON l.id = e.listing_id
  WHERE l.user_id = _uid
    AND e.created_at >= _since;

  SELECT jsonb_build_object(
    'visits', count(*) FILTER (WHERE e.event_type = 'visit'),
    'product_clicks', count(*) FILTER (WHERE e.event_type = 'product_click'),
    'whatsapp', count(*) FILTER (WHERE e.event_type = 'whatsapp'),
    'phone', count(*) FILTER (WHERE e.event_type = 'phone'),
    'shares', count(*) FILTER (WHERE e.event_type = 'share')
  )
  INTO _shop_events
  FROM public.shop_events e
  WHERE e.shop_id = _uid
    AND e.created_at >= _since;

  SELECT jsonb_build_object(
    'profile_views', count(*) FILTER (WHERE e.event_type = 'profile_view'),
    'contact_actions', count(*) FILTER (WHERE e.event_type = 'contact_click'),
    'whatsapp', count(*) FILTER (WHERE e.event_type = 'whatsapp'),
    'calls', count(*) FILTER (WHERE e.event_type = 'call'),
    'shares', count(*) FILTER (WHERE e.event_type = 'share')
  )
  INTO _artisan_events
  FROM public.artisan_events e
  WHERE e.artisan_id = _uid
    AND e.created_at >= _since;

  SELECT COALESCE(jsonb_agg(t ORDER BY t.views DESC, t.title), '[]'::jsonb)
  INTO _top
  FROM (
    SELECT
      l.id,
      l.title,
      p.views,
      p.clicks,
      p.impressions,
      p.saves,
      CASE WHEN p.impressions > 0 THEN round(100.0 * p.clicks / p.impressions, 2) ELSE 0 END AS ctr
    FROM public.listings l
    CROSS JOIN LATERAL (
      SELECT
        count(*) FILTER (WHERE e.event_type = 'view') AS views,
        count(*) FILTER (WHERE e.event_type = 'click') AS clicks,
        count(*) FILTER (WHERE e.event_type = 'impression') AS impressions,
        count(*) FILTER (WHERE e.event_type = 'save') AS saves
      FROM public.listing_events e
      WHERE e.listing_id = l.id AND e.created_at >= _since
    ) p
    WHERE l.user_id = _uid
    ORDER BY p.views DESC, l.created_at DESC
    LIMIT 10
  ) t;

  IF _tier IN ('pro', 'vip') THEN
    SELECT COALESCE(jsonb_agg(t ORDER BY t.views DESC, t.title), '[]'::jsonb)
    INTO _performance
    FROM (
      SELECT
        l.id,
        l.title,
        l.status,
        l.is_promoted,
        p.impressions,
        p.views,
        p.clicks,
        p.saves,
        p.chats,
        p.shares,
        p.whatsapp AS whatsapp_clicks,
        p.phone AS phone_clicks,
        CASE WHEN p.impressions > 0 THEN round(100.0 * p.clicks / p.impressions, 2) ELSE 0 END AS ctr
      FROM public.listings l
      CROSS JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE e.event_type = 'impression') AS impressions,
          count(*) FILTER (WHERE e.event_type = 'view') AS views,
          count(*) FILTER (WHERE e.event_type = 'click') AS clicks,
          count(*) FILTER (WHERE e.event_type = 'save') AS saves,
          count(*) FILTER (WHERE e.event_type = 'chat') AS chats,
          count(*) FILTER (WHERE e.event_type = 'share') AS shares,
          count(*) FILTER (WHERE e.event_type = 'whatsapp') AS whatsapp,
          count(*) FILTER (WHERE e.event_type = 'phone') AS phone
        FROM public.listing_events e
        WHERE e.listing_id = l.id AND e.created_at >= _since
      ) p
      WHERE l.user_id = _uid
      ORDER BY p.views DESC, l.created_at DESC
      LIMIT 25
    ) t;
  END IF;

  RETURN _summary || jsonb_build_object(
    'tier', _tier,
    'level', CASE _tier WHEN 'free' THEN 'basic' WHEN 'lite' THEN 'basic' ELSE 'advanced' END,
    'period_days', _days_clamped,
    'events_last_period', _events,
    'shop_events_last_period', _shop_events,
    'artisan_events_last_period', _artisan_events,
    'top_listings', _top,
    'product_performance', _performance,
    'ctr', _events->'ctr'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_vendor_analytics(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vendor_analytics(integer) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
