-- Additive route-map storage for the checkpoint monitor page.
-- Does not alter existing tables, RPCs, or timing columns.
--
-- One row per event-wide map (category_id IS NULL) or per category.
-- route_points holds a simplified [{lat,lng}, ...] polyline from a GPX upload.
-- cp_pins holds { [station_id]: { lat, lng } }.

create table if not exists public.route_maps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid references public.categories (id) on delete cascade,
  route_points jsonb not null default '[]'::jsonb,
  route_meta jsonb not null default '{}'::jsonb,
  cp_pins jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists route_maps_event_id_idx on public.route_maps (event_id);
create index if not exists route_maps_category_id_idx on public.route_maps (category_id);

create unique index if not exists route_maps_event_scope_uidx
  on public.route_maps (event_id)
  where category_id is null;

create unique index if not exists route_maps_event_category_uidx
  on public.route_maps (event_id, category_id)
  where category_id is not null;

comment on table public.route_maps is
  'Uploaded GPX route + CP pin coordinates for the route monitor. Scoped by event_id and optional category_id.';
comment on column public.route_maps.route_points is
  'Simplified polyline as [{ "lat": number, "lng": number }, ...].';
comment on column public.route_maps.cp_pins is
  'Station pin coordinates as { [station_id]: { "lat": number, "lng": number } }.';

alter table public.route_maps enable row level security;

drop policy if exists route_maps_select_staff on public.route_maps;
create policy route_maps_select_staff on public.route_maps
  for select to authenticated
  using ((select private.current_staff_role(route_maps.event_id)) is not null);

drop policy if exists route_maps_insert_admin on public.route_maps;
create policy route_maps_insert_admin on public.route_maps
  for insert to authenticated
  with check ((select private.is_admin(route_maps.event_id)));

drop policy if exists route_maps_update_admin on public.route_maps;
create policy route_maps_update_admin on public.route_maps
  for update to authenticated
  using ((select private.is_admin(route_maps.event_id)))
  with check ((select private.is_admin(route_maps.event_id)));

drop policy if exists route_maps_delete_admin on public.route_maps;
create policy route_maps_delete_admin on public.route_maps
  for delete to authenticated
  using ((select private.is_admin(route_maps.event_id)));

revoke all on public.route_maps from anon;

grant select, insert, update, delete on public.route_maps to authenticated;
grant select, insert, update, delete on public.route_maps to service_role;
