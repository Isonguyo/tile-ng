-- Wallet deposits require administrator verification; plans are funded from
-- the verified wallet balance.
ALTER TYPE public.listing_status ADD VALUE IF NOT EXISTS 'paused';

CREATE TABLE IF NOT EXISTS public.wallet_deposit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  bank_transaction_reference text NOT NULL,
  proof_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.wallet_deposit_requests
  ADD COLUMN IF NOT EXISTS bank_transaction_reference text,
  ADD COLUMN IF NOT EXISTS proof_path text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_note text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS wallet_deposit_requests_reference_unique
  ON public.wallet_deposit_requests (lower(btrim(bank_transaction_reference)))
  WHERE bank_transaction_reference IS NOT NULL AND btrim(bank_transaction_reference) <> '';
CREATE INDEX IF NOT EXISTS wallet_deposit_requests_status_submitted_idx
  ON public.wallet_deposit_requests (status, submitted_at DESC);

ALTER TABLE public.wallet_deposit_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wallet_deposit_requests_select_own_or_admin ON public.wallet_deposit_requests;
CREATE POLICY wallet_deposit_requests_select_own_or_admin
  ON public.wallet_deposit_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS wallet_deposit_requests_admin_update ON public.wallet_deposit_requests;
CREATE POLICY wallet_deposit_requests_admin_update
  ON public.wallet_deposit_requests FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
REVOKE ALL ON public.wallet_deposit_requests FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.wallet_deposit_requests TO authenticated;

-- Use the established private proof bucket for both wallet deposits and
-- legacy subscription-payment proofs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-proofs', 'payment-proofs', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
DROP POLICY IF EXISTS "Users upload own payment proofs" ON storage.objects;
CREATE POLICY "Users upload own payment proofs" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-proofs' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Users and admins read payment proofs" ON storage.objects;
CREATE POLICY "Users and admins read payment proofs" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_role(auth.uid(), 'admin'))
  );

-- Keep the configured destination in sync with the wallet deposit instructions.
INSERT INTO public.manual_payment_settings
  (id, bank_name, account_name, account_number, transfer_instructions, enabled)
VALUES
  (1, 'PalmPay', 'FAITH ALI EMMANUEL', '8937914415',
   'Transfer the exact amount, then submit your bank transaction reference and payment screenshot. Deposits are credited after admin verification within 24 hours.', true)
ON CONFLICT (id) DO UPDATE SET
  bank_name = EXCLUDED.bank_name,
  account_name = EXCLUDED.account_name,
  account_number = EXCLUDED.account_number,
  transfer_instructions = EXCLUDED.transfer_instructions,
  enabled = EXCLUDED.enabled,
  updated_at = now();

CREATE OR REPLACE FUNCTION public.guard_wallet_balance_updates()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance THEN
    RAISE EXCEPTION 'Wallet balance can only be changed by verified Tile payment operations';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_wallet_balance_updates ON public.profiles;
CREATE TRIGGER trg_guard_wallet_balance_updates
  BEFORE UPDATE OF wallet_balance ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_wallet_balance_updates();

CREATE OR REPLACE FUNCTION public.prevent_listing_moderation_escalation()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  IF current_setting('tile.owner_listing_status_rpc', true) = 'on'
     AND auth.uid() = OLD.user_id
     AND NEW.user_id = OLD.user_id
     AND NEW.status IN ('pending', 'paused') THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.is_promoted IS DISTINCT FROM OLD.is_promoted
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.is_prelaunch IS DISTINCT FROM OLD.is_prelaunch THEN
    RAISE EXCEPTION 'Not allowed to modify moderation or publication fields';
  END IF;
  RETURN NEW;
END;
$$;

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
        _owner_status_rpc boolean := COALESCE(current_setting('tile.owner_listing_status_rpc', true), '') = 'on';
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

        IF public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
        IF auth.uid() IS NULL OR auth.uid() <> OLD.user_id THEN
          RAISE EXCEPTION 'Not authorized to modify this listing';
        END IF;
        IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
          RAISE EXCEPTION 'Listing ownership cannot be changed';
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

        IF (NEW.status IS DISTINCT FROM OLD.status
            AND NOT (_owner_status_rpc AND NEW.status IN ('pending', 'paused')))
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

CREATE OR REPLACE FUNCTION public.owner_update_listing(
  p_listing_id uuid,
  p_title text,
  p_description text,
  p_price numeric,
  p_category text,
  p_condition public.item_condition,
  p_brand text,
  p_location text,
  p_images text[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _updated_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NULLIF(btrim(p_title), '') IS NULL OR NULLIF(btrim(p_description), '') IS NULL
     OR NULLIF(btrim(p_category), '') IS NULL OR NULLIF(btrim(p_location), '') IS NULL THEN
    RAISE EXCEPTION 'Title, description, category, and location are required';
  END IF;
  IF p_price < 0 THEN RAISE EXCEPTION 'Price cannot be negative'; END IF;
  IF COALESCE(cardinality(p_images), 0) > 8 THEN RAISE EXCEPTION 'A listing can have up to 8 images'; END IF;

  PERFORM 1 FROM public.listings WHERE id = p_listing_id AND user_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found or not owned by you'; END IF;
  PERFORM set_config('tile.owner_listing_status_rpc', 'on', true);
  UPDATE public.listings
  SET title = btrim(p_title),
      description = btrim(p_description),
      price = p_price,
      category = btrim(p_category),
      condition = p_condition,
      brand = NULLIF(btrim(p_brand), ''),
      location = btrim(p_location),
      images = COALESCE(p_images, '{}'::text[]),
      status = 'pending'
  WHERE id = p_listing_id AND user_id = _uid
  RETURNING id INTO _updated_id;
  RETURN _updated_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_pause_listing(p_listing_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _status public.listing_status; _updated_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT status INTO _status FROM public.listings
  WHERE id = p_listing_id AND user_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found or not owned by you'; END IF;
  IF _status = 'paused' THEN RAISE EXCEPTION 'Listing is already paused'; END IF;
  PERFORM set_config('tile.owner_listing_status_rpc', 'on', true);
  UPDATE public.listings SET status = 'paused'
  WHERE id = p_listing_id AND user_id = _uid RETURNING id INTO _updated_id;
  RETURN _updated_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_reactivate_listing(p_listing_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _updated_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM set_config('tile.owner_listing_status_rpc', 'on', true);
  UPDATE public.listings SET status = 'pending'
  WHERE id = p_listing_id AND user_id = _uid AND status = 'paused'
  RETURNING id INTO _updated_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paused listing not found or not owned by you'; END IF;
  RETURN _updated_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_wallet_deposit(
  p_amount numeric,
  p_reference text,
  p_proof_url text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE
  _uid uuid := auth.uid();
  _proof storage.objects%ROWTYPE;
  _deposit_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter a valid deposit amount'; END IF;
  IF NULLIF(btrim(p_reference), '') IS NULL OR length(btrim(p_reference)) > 100 THEN
    RAISE EXCEPTION 'Enter a valid bank transaction reference';
  END IF;
  IF p_proof_url IS NULL OR p_proof_url !~* ('^' || _uid::text || '/[a-f0-9-]+\.(png|jpe?g|webp)$') THEN
    RAISE EXCEPTION 'Upload a valid PNG, JPG, JPEG, or WebP screenshot';
  END IF;

  SELECT * INTO _proof
  FROM storage.objects
  WHERE bucket_id = 'payment-proofs' AND name = p_proof_url;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uploaded payment screenshot was not found'; END IF;
  IF COALESCE(
       _proof.metadata->>'mimetype',
       _proof.metadata->>'contentType',
       _proof.metadata->>'content_type',
       ''
     ) NOT IN ('image/png', 'image/jpeg', 'image/webp')
     OR COALESCE((_proof.metadata->>'size')::bigint, 0) > 5242880 THEN
    RAISE EXCEPTION 'Payment screenshot must be PNG, JPG, or WebP and no larger than 5 MB';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.wallet_deposit_requests d
    WHERE lower(btrim(d.bank_transaction_reference)) = lower(btrim(p_reference))
  ) THEN
    RAISE EXCEPTION 'This bank transaction reference has already been submitted';
  END IF;

  INSERT INTO public.wallet_deposit_requests
    (user_id, amount, bank_transaction_reference, proof_path, status, submitted_at)
  VALUES (_uid, p_amount, btrim(p_reference), p_proof_url, 'pending', now())
  RETURNING id INTO _deposit_id;
  RETURN _deposit_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_wallet_deposit_requests(p_status text DEFAULT 'pending')
RETURNS TABLE (
  id uuid,
  user_id uuid,
  full_name text,
  email text,
  amount numeric,
  bank_transaction_reference text,
  proof_path text,
  status text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  admin_note text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT d.id, d.user_id, COALESCE(p.full_name, p.business_name, 'Tile user')::text,
         u.email::text, d.amount, d.bank_transaction_reference, d.proof_path,
         d.status, d.submitted_at, d.reviewed_at, d.admin_note
  FROM public.wallet_deposit_requests d
  LEFT JOIN public.profiles p ON p.id = d.user_id
  LEFT JOIN auth.users u ON u.id = d.user_id
  WHERE COALESCE(p_status, 'all') = 'all' OR d.status = p_status
  ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.submitted_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_approve_wallet_deposit(p_deposit_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _admin uuid := auth.uid();
  _deposit public.wallet_deposit_requests%ROWTYPE;
BEGIN
  IF _admin IS NULL OR NOT public.has_role(_admin, 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO _deposit FROM public.wallet_deposit_requests
  WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND OR _deposit.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending wallet deposit not found';
  END IF;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance + _deposit.amount
  WHERE id = _deposit.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found'; END IF;

  INSERT INTO public.wallet_transactions (user_id, amount, tx_type, reference)
  VALUES (_deposit.user_id, _deposit.amount, 'deposit', 'wallet-deposit:' || _deposit.id::text);

  UPDATE public.wallet_deposit_requests
  SET status = 'approved', reviewed_at = now(), reviewed_by = _admin,
      admin_note = NULL, updated_at = now()
  WHERE id = _deposit.id;
  RETURN _deposit.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_wallet_deposit(
  p_deposit_id uuid,
  p_admin_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _admin uuid := auth.uid();
  _deposit public.wallet_deposit_requests%ROWTYPE;
BEGIN
  IF _admin IS NULL OR NOT public.has_role(_admin, 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NULLIF(btrim(p_admin_note), '') IS NULL THEN
    RAISE EXCEPTION 'Provide a reason when rejecting a deposit';
  END IF;

  SELECT * INTO _deposit FROM public.wallet_deposit_requests
  WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND OR _deposit.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending wallet deposit not found';
  END IF;

  UPDATE public.wallet_deposit_requests
  SET status = 'rejected', reviewed_at = now(), reviewed_by = _admin,
      admin_note = btrim(p_admin_note), updated_at = now()
  WHERE id = _deposit.id;
  RETURN _deposit.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.purchase_plan_with_wallet(p_tier public.sub_tier)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _profile public.profiles%ROWTYPE;
  _price numeric(12,2);
  _boost_credits integer;
  _start timestamptz;
  _expires timestamptz;
  _balance_after numeric(12,2);
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_tier IS NULL OR p_tier NOT IN ('lite', 'pro', 'vip') THEN
    RAISE EXCEPTION 'Invalid subscription plan';
  END IF;

  SELECT * INTO _profile FROM public.profiles WHERE id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile not found'; END IF;
  IF COALESCE(_profile.tier_locked, false) THEN
    RAISE EXCEPTION 'Your plan is manually assigned; contact support before purchasing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.subscription_payment_requests
    WHERE user_id = _uid AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You have a subscription payment awaiting admin review';
  END IF;
  IF _profile.subscription_until > now()
     AND _profile.subscription_tier <> 'free'
     AND _profile.subscription_tier <> p_tier THEN
    RAISE EXCEPTION 'Your current paid plan is active until %. Renew that plan or wait until it expires.',
      _profile.subscription_until;
  END IF;

  SELECT price_ngn, boost_credits INTO _price, _boost_credits
  FROM public.subscription_plans WHERE tier = p_tier;
  IF NOT FOUND OR COALESCE(_price, 0) <= 0 THEN RAISE EXCEPTION 'Plan price is not configured'; END IF;
  IF COALESCE(_profile.wallet_balance, 0) < _price THEN
    RAISE EXCEPTION 'Insufficient wallet balance; required %, available %',
      _price, COALESCE(_profile.wallet_balance, 0);
  END IF;

  _start := CASE
    WHEN _profile.subscription_tier = p_tier AND _profile.subscription_until > now()
      THEN _profile.subscription_until
    ELSE now()
  END;
  _expires := _start + interval '30 days';
  _balance_after := COALESCE(_profile.wallet_balance, 0) - _price;

  UPDATE public.subscription_payment_requests
  SET status = 'cancelled', updated_at = now(), admin_note = 'Replaced by wallet plan purchase'
  WHERE user_id = _uid AND status = 'awaiting_payment';

  UPDATE public.profiles
  SET wallet_balance = _balance_after,
      subscription_tier = p_tier,
      subscription_until = _expires,
      promotion_credits = COALESCE(promotion_credits, 0) + COALESCE(_boost_credits, 0)
  WHERE id = _uid;

  INSERT INTO public.wallet_transactions (user_id, amount, tx_type, reference)
  VALUES (_uid, -_price, 'plan_purchase', 'plan-purchase:' || gen_random_uuid()::text);
  INSERT INTO public.subscription_history
    (user_id, tier, amount, wallet_before, wallet_after, started_at, expires_at,
     status, payment_reference, payment_method)
  VALUES (_uid, p_tier, _price, COALESCE(_profile.wallet_balance, 0), _balance_after,
          _start, _expires, 'active', 'wallet:' || gen_random_uuid()::text, 'wallet');

  RETURN jsonb_build_object(
    'tier', p_tier,
    'amount', _price,
    'wallet_balance', _balance_after,
    'subscription_until', _expires
  );
END;
$$;

-- Disable the legacy client-callable credit path. Only admin verification can
-- create a wallet deposit or corresponding ledger entry.
REVOKE ALL ON FUNCTION public.topup_wallet(numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_subscription_payment_order(public.sub_tier) FROM PUBLIC, anon, authenticated;
REVOKE INSERT ON public.wallet_transactions FROM anon, authenticated;

REVOKE ALL ON FUNCTION public.owner_update_listing(uuid, text, text, numeric, text, public.item_condition, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_update_listing(uuid, text, text, numeric, text, public.item_condition, text, text, text[]) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_pause_listing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_pause_listing(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_reactivate_listing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_reactivate_listing(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_wallet_deposit(numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_wallet_deposit(numeric, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_list_wallet_deposit_requests(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_wallet_deposit_requests(text) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_approve_wallet_deposit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_wallet_deposit(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_reject_wallet_deposit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_wallet_deposit(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.purchase_plan_with_wallet(public.sub_tier) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_plan_with_wallet(public.sub_tier) TO authenticated;
