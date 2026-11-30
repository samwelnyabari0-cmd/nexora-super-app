-- Enforce one active owner per verified payout destination across Nexora.
-- The existing destination_token is an opaque provider token; do not assume
-- its format or rewrite it. Raw phone/account details remain outside this table.
create unique index if not exists promotion_payout_destination_one_active_owner
  on public.promotion_payout_destinations(method,destination_token)
  where is_active;
