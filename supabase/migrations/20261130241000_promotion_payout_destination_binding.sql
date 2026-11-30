-- A verified payout destination may be bound to only one active Nexora account.
create unique index if not exists promotion_payout_destination_single_account
  on public.promotion_payout_destinations(destination_token)
  where is_active;
