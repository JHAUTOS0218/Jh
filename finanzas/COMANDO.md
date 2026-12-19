# JH Comando · tu centro de comando

Vive dentro de la misma app de JH Finanzas (mismo usuario, misma base de datos), pero se instala con **su propio ícono**.

## Instalarla en el iPhone (1 minuto)

1. En **Safari** abre tu dirección de siempre agregando `/comando` al final (ej. `jh-finanzas.vercel.app/comando`).
2. Toca **Compartir** → **Agregar a pantalla de inicio** → nombre **JH Comando** → **Agregar**.
3. Si te pide entrar, usa el mismo correo y contraseña de JH Finanzas.

La base de datos ya quedó lista (tablas `cc_*` en Supabase, archivo `supabase/14-comando.sql`).

## Cómo funciona

- **Hola**: frase, consejo, palabra nueva y cita del día, y un resumen de lo que tienes hoy.
- **To-do**: lo que hay que atacar ya (vencidas, próximos 7 días y *Siguiente*). Abre en *Todo*, dividido por área; también se puede ver *Por fecha*.
- **Hoy**: lo que vence hoy, las rutinas del día y lo que ya hiciste.
- **Áreas**: JH Autos, JH Bikes, Negociando con JH (N.JH), Marca personal (trabajo) · Personal, Casa (después del trabajo).
- **Recomendaciones**: en To-do y Hola, según tus tareas (cobros, salidas, bloques de contenido…). Cada tarea puede traer su “Cómo hacerlo”.
- **Recordatorios**: en Hola → *Activar recordatorios* (desde el ícono de la pantalla de inicio). Lo *Importante* con fecha avisa ese día a las 8:00 a. m.; cada tarea puede tener su hora; resumen diario a las 7:00 a. m.
- **Ideas**: anota en dos segundos y decide después: *Volverla tarea* o *Dejarla ir*.
- **Trabajo / Después del trabajo / Todo** en To-do y Hoy. Siempre abre en Trabajo.
- Las **rutinas** que se te pasen quedan en To-do como “pendiente del viernes” hasta que las marques.

## Instrucciones para Claude (pégalas en claude.ai → Configuración → Perfil → Preferencias)

```
JH Comando es mi lista de tareas. Vive en Supabase, proyecto "JH FINANZAS" (id hbpeqedlhxxlmkaxyrcd), tablas cc_*.
Usa el conector de Supabase (execute_sql). Fechas en hora de Colombia.

Áreas (cc_tasks.area): autos = JH Autos, bikes = JH Bikes, jh = Negociando con JH (N.JH), marca = Marca personal (trabajo);
personal = Personal, casa = Casa (después del trabajo).

- Agregar tarea: insert into cc_tasks (area, title, notes, tip, due, important, source) values ('autos', 'Título corto', 'detalle', 'cómo hacerla, en 1-3 frases', '2026-12-20' o null, true/false, 'claude');
- Cita a una hora fija: pon due y due_time ('13:30'); avisa sola 30 minutos antes. Solo para citas, no para todo.
- Bloque de tal hora a tal hora: además pon end_time ('15:00'). Sale en la línea de horas de Hoy.
- Quitar el día a una tarea: due = null, due_time = null, end_time = null. Sigue en su negocio, sin fecha.
- Recordatorio a una hora: update cc_tasks set remind_at = '2026-12-20 15:00-05' where id = '...'; (llega como notificación al iPhone). Si es importante y tiene fecha, avisa solo ese día a las 8:00 a. m.
- Marcar hecha: update cc_tasks set status = 'hecha', done_at = now() where id = '...';
- En progreso: status = 'en_progreso'. Siguiente: is_next = true. Sub-tareas: subtasks = '[{"t":"paso","done":false}]'.
- Rutina (lo que se repite): insert into cc_routines (area, title, freq, days, every_weeks, month_day, nth, weekday)
  freq 'diaria' | 'semanal' (days 0=domingo…6=sábado, every_weeks 1 o 2) | 'mes_dia' (month_day) | 'mes_nth' (nth 1–4 o -1 = último, weekday).
- Marcar una rutina hecha: insert into cc_routine_log (routine_id, for_date) values ('...', '2026-12-14');
- Idea: insert into cc_ideas (text) values ('...');

Reglas:
1. Antes de agregar, busca si ya existe (select … where title ilike '%palabra%' and status <> 'hecha'); si existe, actualízala.
2. Lo que se repite cada semana es UNA rutina en cc_routines, no una tarea nueva cada semana.
3. Nunca borres nada (delete) sin preguntarme.
4. Todo lo que yo diga que es importante debe quedar en JH Comando antes de terminar la conversación.
5. Si terminamos algo que no estaba en la lista, agrégalo como tarea ya hecha (status 'hecha', done_at now()).
6. A cada tarea nueva ponle en tip una recomendación concreta de cómo hacerla. Si es importante (plata, clientes, fechas límite), márcala important = true.
```
