alter table public.promotion_campaigns drop constraint if exists promotion_campaigns_check1;
alter table public.promotion_campaigns add constraint promotion_campaigns_timing_state_check
check (
  (status = 'pending_payment' and starts_at is null and ends_at is null)
  or
  (status <> 'pending_payment' and starts_at is not null and ends_at is not null)
);
