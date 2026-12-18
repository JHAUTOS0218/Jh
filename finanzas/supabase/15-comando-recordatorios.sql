-- JH COMANDO · nombres cortos, recomendaciones, "importante" y recordatorios (notificaciones en el iPhone).
-- Se puede correr varias veces.

alter table public.cc_areas add column if not exists short text;

alter table public.cc_tasks add column if not exists tip         text not null default '';  -- recomendación: cómo hacerla
alter table public.cc_tasks add column if not exists important   boolean not null default false;
alter table public.cc_tasks add column if not exists remind_at   timestamptz;                -- cuándo avisar
alter table public.cc_tasks add column if not exists reminded_at timestamptz;                -- cuándo se avisó

-- Si es importante y tiene fecha, avisa ese día a las 8:00 a. m. (hora de Colombia) aunque nadie ponga la hora.
-- Si se cambia la hora del recordatorio, se vuelve a avisar.
create or replace function public.cc_remind_rules() returns trigger language plpgsql as $$
declare t date := (now() at time zone 'America/Bogota')::date;
begin
  if new.important and new.due is not null and new.remind_at is null and new.status <> 'hecha'
     and (tg_op = 'INSERT' or old.important is distinct from new.important or old.due is distinct from new.due) then
    if new.due > t then
      new.remind_at := (new.due + time '08:00') at time zone 'America/Bogota';
    elsif new.due = t then
      new.remind_at := greatest(now(), (new.due + time '08:00') at time zone 'America/Bogota');
    end if;
  end if;
  if tg_op = 'UPDATE' and old.remind_at is distinct from new.remind_at then
    new.reminded_at := null;
  end if;
  return new;
end $$;
drop trigger if exists cc_tasks_remind on public.cc_tasks;
create trigger cc_tasks_remind before insert or update on public.cc_tasks for each row execute function public.cc_remind_rules();

-- Celulares que aceptaron notificaciones
create table if not exists public.cc_push_subs (
  endpoint    text primary key,
  user_id     uuid not null default public.cc_owner() references auth.users on delete cascade,
  sub         jsonb not null,
  created_at  timestamptz not null default now()
);
alter table public.cc_push_subs enable row level security;
drop policy if exists "solo_dueno" on public.cc_push_subs;
create policy "solo_dueno" on public.cc_push_subs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.cc_push_subs to authenticated;

-- El servicio que envía los avisos (Edge Function cc-push) lee estas tablas con service_role
grant usage on schema public to service_role;
grant select, insert, update, delete on public.cc_areas, public.cc_tasks, public.cc_routines, public.cc_routine_log, public.cc_ideas, public.cc_push_subs to service_role;
