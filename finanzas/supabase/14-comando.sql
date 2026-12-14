-- JH COMANDO · Centro de comando (tareas, rutinas e ideas) en la misma base de JH Finanzas.
-- Se puede correr varias veces sin dañar nada.

-- Dueño por defecto: el usuario que inició sesión; si quien escribe es Claude desde un chat
-- (conector de Supabase, sin sesión), se usa el único usuario de la app.
create or replace function public.cc_owner() returns uuid
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.uid(), (select id from auth.users order by created_at limit 1));
$$;

create table if not exists public.cc_areas (
  id        text not null,                       -- autos, bikes, jh, marca, personal, casa
  user_id   uuid not null default public.cc_owner() references auth.users on delete cascade,
  name      text not null,
  color     text not null default '#8A9599',
  kind      text not null default 'trabajo' check (kind in ('trabajo','personal')),
  sort      int  not null default 0,
  primary key (user_id, id)
);

create table if not exists public.cc_tasks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default public.cc_owner() references auth.users on delete cascade,
  area        text not null,
  title       text not null,
  notes       text not null default '',
  due         date,
  status      text not null default 'pendiente' check (status in ('pendiente','en_progreso','hecha')),
  is_next     boolean not null default false,     -- marcada como "siguiente"
  subtasks    jsonb not null default '[]'::jsonb, -- [{"t":"texto","done":false}]
  done_at     timestamptz,
  source      text not null default 'app',        -- app | claude
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists cc_tasks_user_status on public.cc_tasks (user_id, status);

-- Rutinas: diaria, ciertos días de la semana (cada 1 o 2 semanas), un día del mes,
-- o "el n-ésimo <día> del mes" (ej. primer viernes).
create table if not exists public.cc_routines (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default public.cc_owner() references auth.users on delete cascade,
  area        text not null,
  title       text not null,
  notes       text not null default '',
  freq        text not null check (freq in ('diaria','semanal','mes_dia','mes_nth')),
  days        int[] not null default '{}',        -- semanal: 0=domingo … 6=sábado
  every_weeks int not null default 1,             -- semanal: cada 1 o 2 semanas
  month_day   int,                                -- mes_dia: 1..31
  nth         int,                                -- mes_nth: 1..4, -1 = el último
  weekday     int,                                -- mes_nth: 0..6
  start_date  date not null default (now() at time zone 'America/Bogota')::date,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.cc_routine_log (
  routine_id  uuid not null references public.cc_routines on delete cascade,
  for_date    date not null,
  user_id     uuid not null default public.cc_owner() references auth.users on delete cascade,
  done_at     timestamptz not null default now(),
  primary key (routine_id, for_date)
);

create table if not exists public.cc_ideas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default public.cc_owner() references auth.users on delete cascade,
  text        text not null,
  area        text,
  status      text not null default 'nueva' check (status in ('nueva','tarea','soltada')),
  created_at  timestamptz not null default now()
);

create or replace function public.cc_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists cc_tasks_touch on public.cc_tasks;
create trigger cc_tasks_touch before update on public.cc_tasks for each row execute function public.cc_touch();

do $$
declare t text;
begin
  foreach t in array array['cc_areas','cc_tasks','cc_routines','cc_routine_log','cc_ideas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "solo_dueno" on public.%I', t);
    execute format('create policy "solo_dueno" on public.%I for all to authenticated
                      using (user_id = (select auth.uid()))
                      with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; -- ya estaba
    end;
  end loop;
end $$;
grant execute on function public.cc_owner() to authenticated;

comment on table public.cc_tasks is 'JH Comando. Antes de agregar, buscar si ya existe (ilike en title). Nunca borrar sin permiso. Lo repetitivo va en cc_routines.';
