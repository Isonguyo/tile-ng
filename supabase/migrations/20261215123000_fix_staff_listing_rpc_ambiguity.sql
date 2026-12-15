CREATE OR REPLACE FUNCTION public.list_my_staff_accounts()
RETURNS TABLE(
  id uuid,
  email text,
  full_name text,
  role text,
  status text,
  invited_at timestamptz,
  joined_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _owner uuid := public.merchant_owner_for_user(auth.uid());
  _tier public.sub_tier;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT public.effective_tier(p.subscription_tier, p.subscription_until)
  INTO _tier
  FROM public.profiles AS p
  WHERE p.id = _owner;

  IF COALESCE(_tier, 'free') <> 'vip' THEN
    RAISE EXCEPTION 'Staff accounts are a VIP feature';
  END IF;

  RETURN QUERY
  SELECT ms.id, ms.email, p.full_name, ms.role, ms.status, ms.invited_at, ms.joined_at
  FROM public.merchant_staff AS ms
  LEFT JOIN public.profiles AS p ON p.id = ms.member_id
  WHERE ms.owner_id = _owner
  ORDER BY ms.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_my_staff_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_staff_accounts() TO authenticated;

NOTIFY pgrst, 'reload schema';
