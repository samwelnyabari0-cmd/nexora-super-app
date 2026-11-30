-- Enforce one active owner per verified payout destination across Nexora.
-- Destination tokens are keyed hashes; raw account/phone numbers must never be stored.
alter table public.promotion_payout_destinations
  add constraint promotion_payout_destination_token_hash_check
  check (destination_token ~ '^[0-9a-f]{64}$') not valid;
alter table public.promotion_payout_destinations
  validate constraint promotion_payout_destination_token_hash_check;

drop index if exists public.promotion_payout_one_active_destination;
create unique index if not exists promotion_payout_one_active_destination_per_owner
  on public.promotion_payout_destinations(user_id)
  where is_active;

create unique index if not exists promotion_payout_destination_one_active_owner
  on public.promotion_payout_destinations(method,destination_token)
  where is_active;
