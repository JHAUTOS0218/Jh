-- JH COMANDO · hora opcional para las citas. Si tiene fecha y hora, avisa 30 minutos antes.
alter table public.cc_tasks add column if not exists due_time time;

create or replace function public.cc_remind_rules() returns trigger language plpgsql as $$
declare t date := (now() at time zone 'America/Bogota')::date;
begin
  if new.status <> 'hecha' and new.due is not null and new.due_time is not null
     and (tg_op = 'INSERT' or old.due is distinct from new.due or old.due_time is distinct from new.due_time)
     and (tg_op = 'INSERT' or new.remind_at is not distinct from old.remind_at) then
    -- cita con hora: 30 minutos antes (si ya pasó ese momento pero no la cita, avisa enseguida)
    if ((new.due + new.due_time) at time zone 'America/Bogota') > now() then
      new.remind_at := greatest(now(), ((new.due + new.due_time) at time zone 'America/Bogota') - interval '30 minutes');
    end if;
  elsif new.important and new.due is not null and new.due_time is null and new.remind_at is null and new.status <> 'hecha'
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
