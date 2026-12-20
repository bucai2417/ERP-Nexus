CREATE FUNCTION public.resolve_portal_tenant(token_value text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $$
  SELECT p.tenant_id FROM public.portal_token p
  JOIN public.tenant t ON t.id = p.tenant_id AND t.status = 'ACTIVE'
  WHERE p.token = token_value AND p.status = 'ACTIVE'
    AND (p.expires_at IS NULL OR p.expires_at > current_timestamp)
  LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_portal_tenant(text) FROM PUBLIC;
