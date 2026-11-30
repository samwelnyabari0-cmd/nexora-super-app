-- Allow one active M-Pesa and one active bank destination per promoter,
-- while the cross-account unique index prevents destination sharing.
drop index if exists public.promotion_payout_one_active_destination;
create unique index if not exists promotion_payout_one_active_destination_per_method
  on public.promotion_payout_destinations(user_id,method)
  where is_active;
