-- Keep reservation lifecycle responses idempotent and accurately report terminal states.
create or replace function public.complete_ai_video_generation(
  p_user_id uuid,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.ai_video_generation_reservations%rowtype;
begin
  select *
    into v_reservation
    from public.ai_video_generation_reservations
   where id = p_reservation_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'AI_VIDEO_RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status = 'pending' then
    update public.ai_video_generation_reservations
       set status = 'completed', completed_at = now()
     where id = p_reservation_id;

    update public.ai_video_generation_daily_usage
       set used_count = used_count + 1,
           reserved_count = greatest(reserved_count - 1, 0),
           updated_at = now()
     where user_id = p_user_id
       and usage_date = v_reservation.usage_date;

    v_reservation.status := 'completed';
  end if;

  return public.get_ai_video_generation_quota(p_user_id)
    || jsonb_build_object('reservation_id', p_reservation_id, 'reservation_status', v_reservation.status);
end;
$$;

create or replace function public.release_ai_video_generation(
  p_user_id uuid,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.ai_video_generation_reservations%rowtype;
begin
  select *
    into v_reservation
    from public.ai_video_generation_reservations
   where id = p_reservation_id
     and user_id = p_user_id
   for update;

  if not found then
    raise exception 'AI_VIDEO_RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status = 'pending' then
    update public.ai_video_generation_reservations
       set status = 'released', completed_at = now()
     where id = p_reservation_id;

    update public.ai_video_generation_daily_usage
       set reserved_count = greatest(reserved_count - 1, 0),
           updated_at = now()
     where user_id = p_user_id
       and usage_date = v_reservation.usage_date;

    v_reservation.status := 'released';
  end if;

  return public.get_ai_video_generation_quota(p_user_id)
    || jsonb_build_object('reservation_id', p_reservation_id, 'reservation_status', v_reservation.status);
end;
$$;

revoke all on function public.complete_ai_video_generation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_ai_video_generation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_ai_video_generation(uuid, uuid) to service_role;
grant execute on function public.release_ai_video_generation(uuid, uuid) to service_role;
