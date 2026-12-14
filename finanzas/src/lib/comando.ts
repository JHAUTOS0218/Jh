// JH Comando · tipos, fechas y reglas de las listas (sin React)

export type Kind = "trabajo" | "personal";
export interface Area { id: string; name: string; color: string; kind: Kind; sort: number }
export interface Sub { t: string; done: boolean }
export interface Task {
  id: string; area: string; title: string; notes: string; due: string | null;
  status: "pendiente" | "en_progreso" | "hecha"; is_next: boolean; subtasks: Sub[];
  done_at: string | null; created_at: string;
}
export type Freq = "diaria" | "semanal" | "mes_dia" | "mes_nth";
export interface Routine {
  id: string; area: string; title: string; notes: string; freq: Freq; days: number[];
  every_weeks: number; month_day: number | null; nth: number | null; weekday: number | null;
  start_date: string; active: boolean; created_at: string;
}
export interface Log { routine_id: string; for_date: string; done_at: string }
export interface Idea { id: string; text: string; area: string | null; status: "nueva" | "tarea" | "soltada"; created_at: string }

export type Mode = "trabajo" | "despues" | "todo";

// ---------------- Fechas (hora local del celular) ----------------
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parse = (s: string) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const today = () => ymd(new Date());
export const dayOf = (iso: string | null) => (iso ? ymd(new Date(iso)) : null);
export const diffDays = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
/** Lunes de la semana de esa fecha */
export const mondayOf = (s: string) => { const d = parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
export const nextMonday = (s: string) => addDays(mondayOf(s), 7);

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const DIAS_CORTOS = ["D", "L", "M", "M", "J", "V", "S"];
export const DIAS_NOMBRE = DIAS;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function shortDate(s: string) { const d = parse(s); return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()]}`; }
export function longToday() {
  const d = new Date();
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"][d.getMonth()]}`;
}
/** "Vencida · lun 8 dic", "Hoy", "Mañana", "jue 18 dic" */
export function dueLabel(due: string, t = today()) {
  const n = diffDays(t, due);
  if (n < 0) return { text: n === -1 ? "Ayer" : `Vencida · ${shortDate(due)}`, late: true };
  if (n === 0) return { text: "Hoy", late: false, today: true };
  if (n === 1) return { text: "Mañana", late: false };
  return { text: shortDate(due), late: false };
}
/** "pendiente del viernes", "pendiente de ayer", "pendiente del viernes 5 dic" */
export function missedLabel(date: string, t = today()) {
  const n = diffDays(date, t);
  const d = parse(date);
  if (n === 1) return "pendiente de ayer";
  if (n < 7) return `pendiente del ${DIAS[d.getDay()]}`;
  return `pendiente del ${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`;
}

// ---------------- Rutinas ----------------
function lastDay(y: number, m: number) { return new Date(y, m + 1, 0).getDate(); }

export function occursOn(r: Routine, s: string): boolean {
  if (!r.active || s < r.start_date) return false;
  const d = parse(s), dow = d.getDay();
  switch (r.freq) {
    case "diaria": return true;
    case "semanal": {
      if (!r.days.includes(dow)) return false;
      const every = Math.max(1, r.every_weeks || 1);
      if (every === 1) return true;
      const weeks = Math.round(diffDays(mondayOf(r.start_date), mondayOf(s)) / 7);
      return weeks % every === 0;
    }
    case "mes_dia": {
      const md = Math.min(r.month_day || 1, lastDay(d.getFullYear(), d.getMonth()));
      return d.getDate() === md;
    }
    case "mes_nth": {
      if (dow !== r.weekday) return false;
      if (r.nth === -1) return d.getDate() + 7 > lastDay(d.getFullYear(), d.getMonth());
      return Math.ceil(d.getDate() / 7) === r.nth;
    }
  }
  return false;
}

export function describeRoutine(r: Routine) {
  switch (r.freq) {
    case "diaria": return "Todos los días";
    case "semanal": {
      const ds = [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const names = ds.length === 7 ? "todos los días" : ds.length === 6 && !ds.includes(0) ? "lunes a sábado"
        : ds.length === 5 && !ds.includes(0) && !ds.includes(6) ? "lunes a viernes" : ds.map((x) => DIAS[x]).join(", ");
      return (r.every_weeks > 1 ? `Cada ${r.every_weeks} semanas: ` : "Cada semana: ") + names;
    }
    case "mes_dia": return `El ${r.month_day} de cada mes`;
    case "mes_nth": {
      const n = r.nth === -1 ? "último" : ["", "primer", "segundo", "tercer", "cuarto"][r.nth || 1];
      return `El ${n} ${DIAS[r.weekday ?? 5]} del mes`;
    }
  }
}

/** Fechas en que tocaba la rutina y no se marcó (antes de hoy). Nunca desaparecen solas. */
export function missedDates(r: Routine, done: Set<string>, t = today()): string[] {
  const out: string[] = [];
  let s = r.start_date > addDays(t, -366) ? r.start_date : addDays(t, -366);
  while (s < t) {
    if (occursOn(r, s) && !done.has(r.id + "|" + s)) out.push(s);
    s = addDays(s, 1);
  }
  return out;
}

// ---------------- Listas ----------------
export type Item =
  | { kind: "task"; key: string; task: Task; area: string }
  | { kind: "rut"; key: string; routine: Routine; date: string; area: string; more: number; missed: boolean };

export interface Model {
  areas: Area[]; areaById: Record<string, Area>; tasks: Task[]; routines: Routine[]; logs: Log[]; ideas: Idea[];
  done: Set<string>;
}

export function buildModel(areas: Area[], tasks: Task[], routines: Routine[], logs: Log[], ideas: Idea[]): Model {
  const areaById: Record<string, Area> = {};
  areas.forEach((a) => (areaById[a.id] = a));
  return { areas, areaById, tasks, routines, logs, ideas, done: new Set(logs.map((l) => l.routine_id + "|" + l.for_date)) };
}

export const kindOf = (m: Model, area: string): Kind => m.areaById[area]?.kind ?? "trabajo";
export const inMode = (m: Model, area: string, mode: Mode) =>
  mode === "todo" ? true : mode === "trabajo" ? kindOf(m, area) === "trabajo" : kindOf(m, area) === "personal";

const open = (t: Task) => t.status !== "hecha";
const byDue = (a: Item, b: Item) => (dueOf(a) || "9999").localeCompare(dueOf(b) || "9999");
function dueOf(i: Item) { return i.kind === "task" ? i.task.due : i.date; }

export function missedItems(m: Model, t = today()): Item[] {
  const out: Item[] = [];
  for (const r of m.routines) {
    const md = missedDates(r, m.done, t);
    if (md.length) out.push({ kind: "rut", key: "r" + r.id + md[0], routine: r, date: md[0], area: r.area, more: md.length - 1, missed: true });
  }
  return out;
}

export function todayRoutineItems(m: Model, t = today()): { pending: Item[]; done: Item[] } {
  const pending: Item[] = [], done: Item[] = [];
  for (const r of m.routines) {
    if (!occursOn(r, t)) continue;
    const it: Item = { kind: "rut", key: "r" + r.id + t, routine: r, date: t, area: r.area, more: 0, missed: false };
    (m.done.has(r.id + "|" + t) ? done : pending).push(it);
  }
  return { pending, done };
}

const ti = (task: Task): Item => ({ kind: "task", key: task.id, task, area: task.area });

export interface TodoGroups { vencidas: Item[]; semana: Item[]; siguiente: Item[]; hechas: Item[] }

/** To-do: vencidas primero, luego los próximos 7 días, luego lo marcado como "siguiente" o en progreso. */
export function todoGroups(m: Model, filter: (area: string) => boolean, t = today()): TodoGroups {
  const tasks = m.tasks.filter((x) => filter(x.area));
  const lim = addDays(t, 7);
  const vencidas = [...tasks.filter((x) => open(x) && x.due && x.due < t).map(ti), ...missedItems(m, t).filter((i) => filter(i.area))].sort(byDue);
  const semana = tasks.filter((x) => open(x) && x.due && x.due >= t && x.due <= lim).map(ti).sort(byDue);
  const siguiente = tasks.filter((x) => open(x) && (!x.due || x.due > lim) && (x.is_next || x.status === "en_progreso")).map(ti).sort(byDue);
  return { vencidas, semana, siguiente, hechas: doneRecent(m, filter, t) };
}

export function doneRecent(m: Model, filter: (area: string) => boolean, t = today(), days = 7): Item[] {
  const from = addDays(t, -(days - 1));
  return m.tasks.filter((x) => filter(x.area) && x.status === "hecha" && (dayOf(x.done_at) || "") >= from)
    .sort((a, b) => (b.done_at || "").localeCompare(a.done_at || "")).map(ti);
}

export interface HoyGroups { pendientes: Item[]; rutinas: Item[]; hechas: Item[] }
export function hoyGroups(m: Model, filter: (area: string) => boolean, t = today()): HoyGroups {
  const pendientes = m.tasks.filter((x) => filter(x.area) && open(x) && x.due === t).map(ti);
  const rt = todayRoutineItems(m, t);
  const hechasT = m.tasks.filter((x) => filter(x.area) && x.status === "hecha" && dayOf(x.done_at) === t).map(ti);
  return { pendientes, rutinas: rt.pending.filter((i) => filter(i.area)), hechas: [...hechasT, ...rt.done.filter((i) => filter(i.area))] };
}

export interface AreaGroups { progreso: Item[]; fecha: Item[]; siguiente: Item[]; resto: Item[]; vencidasRut: Item[]; hechas: Item[] }
export function areaGroups(m: Model, area: string, t = today()): AreaGroups {
  const tasks = m.tasks.filter((x) => x.area === area && open(x));
  const progreso = tasks.filter((x) => x.status === "en_progreso").map(ti).sort(byDue);
  const rest = tasks.filter((x) => x.status !== "en_progreso");
  return {
    progreso,
    fecha: rest.filter((x) => x.due).map(ti).sort(byDue),
    siguiente: rest.filter((x) => !x.due && x.is_next).map(ti),
    resto: rest.filter((x) => !x.due && !x.is_next).map(ti),
    vencidasRut: missedItems(m, t).filter((i) => i.area === area),
    hechas: doneRecent(m, (a) => a === area, t),
  };
}

export function areaPending(m: Model, area: string, t = today()) {
  return m.tasks.filter((x) => x.area === area && open(x)).length + missedItems(m, t).filter((i) => i.area === area).length;
}

/** Cuántas cosas se hicieron cada día (tareas + rutinas) */
export function doneByDay(m: Model): Record<string, number> {
  const c: Record<string, number> = {};
  m.tasks.forEach((x) => { if (x.status === "hecha" && x.done_at) { const d = ymd(new Date(x.done_at)); c[d] = (c[d] || 0) + 1; } });
  m.logs.forEach((l) => { const d = ymd(new Date(l.done_at)); c[d] = (c[d] || 0) + 1; });
  return c;
}

export function weekStats(m: Model, t = today()) {
  const mon = mondayOf(t), sun = addDays(mon, 6);
  const counts = doneByDay(m);
  const days = Array.from({ length: 7 }, (_, i) => { const d = addDays(mon, i); return { date: d, n: counts[d] || 0, isToday: d === t, future: d > t }; });
  // Porcentaje: lo que tocaba esta semana (tareas con fecha en la semana o vencidas, rutinas de la semana) y cuánto se hizo
  let total = 0, hechas = 0;
  for (const x of m.tasks) {
    const doneThisWeek = x.status === "hecha" && (dayOf(x.done_at) || "") >= mon;
    const dueThisWeek = x.due && x.due <= sun && (x.due >= mon || x.status !== "hecha");
    if (dueThisWeek || doneThisWeek) { total++; if (x.status === "hecha") hechas++; }
  }
  for (const r of m.routines) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(mon, i);
      if (occursOn(r, d)) { total++; if (m.done.has(r.id + "|" + d)) hechas++; }
    }
  }
  const pct = total ? Math.round((hechas / total) * 100) : 0;
  // Racha: días seguidos con al menos una cosa hecha (si hoy aún no, cuenta desde ayer)
  let streak = 0, d = counts[t] ? t : addDays(t, -1);
  while (counts[d]) { streak++; d = addDays(d, -1); }
  return { days, pct, streak, total, hechas };
}
