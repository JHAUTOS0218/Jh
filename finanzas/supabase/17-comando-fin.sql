-- JH Comando · hora de fin para los eventos de la línea de horas ("de 3 a 5")
alter table public.cc_tasks add column if not exists end_time time;
