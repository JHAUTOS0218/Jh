"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb, errorText } from "@/lib/supabase";
import {
  addDays, buildModel, today, type Area, type Idea, type Log, type Routine, type Task,
} from "@/lib/comando";

type Toast = (msg: string) => void;

/** Carga las 5 tablas de JH Comando, escucha cambios en vivo (por ejemplo cuando Claude agrega algo) y guarda. */
export function useComando(enabled: boolean, toast: Toast) {
  const [areas, setAreas] = useState<Area[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const c = sb();
    const since = new Date(Date.now() - 400 * 864e5).toISOString();
    const [a, t, r, l, i] = await Promise.all([
      c.from("cc_areas").select("*").order("sort"),
      c.from("cc_tasks").select("*").or(`status.neq.hecha,done_at.gte.${since}`).order("created_at"),
      c.from("cc_routines").select("*").order("created_at"),
      c.from("cc_routine_log").select("routine_id,for_date,done_at").gte("for_date", addDays(today(), -400)),
      c.from("cc_ideas").select("*").order("created_at", { ascending: false }),
    ]);
    const err = a.error || t.error || r.error || l.error || i.error;
    if (err) {
      setError(/cc_areas|relation .* does not exist|schema cache/i.test(err.message)
        ? "Falta crear las tablas de JH Comando: en Supabase → SQL Editor corre el archivo 14-comando.sql."
        : errorText(err));
      setLoaded(true);
      return;
    }
    setError(null);
    setAreas(a.data as Area[]);
    setTasks((t.data as Task[]).map((x) => ({ ...x, subtasks: Array.isArray(x.subtasks) ? x.subtasks : [] })));
    setRoutines(r.data as Routine[]);
    setLogs(l.data as Log[]);
    setIdeas(i.data as Idea[]);
    setLoaded(true);
  }, []);

  const reloadSoon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { load(); }, 500);
  }, [load]);

  useEffect(() => {
    if (!enabled) return;
    load();
    const ch = sb().channel("jh-comando");
    for (const table of ["cc_tasks", "cc_routines", "cc_routine_log", "cc_ideas", "cc_areas"])
      ch.on("postgres_changes", { event: "*", schema: "public", table }, reloadSoon);
    ch.subscribe();
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    // A medianoche cambia el día: se vuelve a pintar todo
    const tick = setInterval(() => setLogs((x) => [...x]), 60_000);
    return () => { sb().removeChannel(ch); document.removeEventListener("visibilitychange", onVis); clearInterval(tick); };
  }, [enabled, load, reloadSoon]);

  const run = useCallback(async (p: PromiseLike<{ error: unknown }>) => {
    const { error } = await p;
    if (error) { toast(errorText(error)); load(); return false; }
    return true;
  }, [toast, load]);

  // ---------------- Tareas ----------------
  const addTask = useCallback(async (v: { area: string; title: string; due: string | null; notes?: string; done?: boolean; important?: boolean; due_time?: string | null; end_time?: string | null }) => {
    const row = { area: v.area, title: v.title, due: v.due, due_time: v.due_time ?? null, ...(v.end_time ? { end_time: v.end_time } : {}), notes: v.notes ?? "", important: !!v.important, status: v.done ? "hecha" : "pendiente", done_at: v.done ? new Date().toISOString() : null };
    const { data, error } = await sb().from("cc_tasks").insert(row).select().single();
    if (error) { toast(errorText(error)); return null; }
    setTasks((ts) => [...ts, { ...(data as Task), subtasks: [] }]);
    return data as Task;
  }, [toast]);

  const updateTask = useCallback(async (id: string, patch: Partial<Task>) => {
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    const { data, error } = await sb().from("cc_tasks").update(patch).eq("id", id).select().single();
    if (error) { toast(errorText(error)); load(); return false; }
    // la base puede poner sola la hora del recordatorio (tareas importantes con fecha)
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...(data as Task), subtasks: Array.isArray((data as Task).subtasks) ? (data as Task).subtasks : [] } : t)));
    return true;
  }, [toast, load]);

  const deleteTask = useCallback((id: string) => {
    setTasks((ts) => ts.filter((t) => t.id !== id));
    return run(sb().from("cc_tasks").delete().eq("id", id));
  }, [run]);

  // ---------------- Rutinas ----------------
  const logRoutine = useCallback((routine_id: string, for_date: string, done: boolean) => {
    if (done) {
      setLogs((ls) => [...ls, { routine_id, for_date, done_at: new Date().toISOString() }]);
      return run(sb().from("cc_routine_log").upsert({ routine_id, for_date }));
    }
    setLogs((ls) => ls.filter((l) => !(l.routine_id === routine_id && l.for_date === for_date)));
    return run(sb().from("cc_routine_log").delete().eq("routine_id", routine_id).eq("for_date", for_date));
  }, [run]);

  const saveRoutine = useCallback(async (r: Partial<Routine> & { id?: string }) => {
    const { id, created_at: _c, ...rest } = r as Routine;
    void _c;
    if (id) {
      setRoutines((rs) => rs.map((x) => (x.id === id ? { ...x, ...rest } : x)));
      return run(sb().from("cc_routines").update(rest).eq("id", id));
    }
    const { data, error } = await sb().from("cc_routines").insert({ ...rest, start_date: today() }).select().single();
    if (error) { toast(errorText(error)); return false; }
    setRoutines((rs) => [...rs, data as Routine]);
    return true;
  }, [run, toast]);

  const deleteRoutine = useCallback((id: string) => {
    setRoutines((rs) => rs.filter((x) => x.id !== id));
    return run(sb().from("cc_routines").delete().eq("id", id));
  }, [run]);

  // ---------------- Ideas ----------------
  const addIdea = useCallback(async (text: string) => {
    const { data, error } = await sb().from("cc_ideas").insert({ text }).select().single();
    if (error) { toast(errorText(error)); return; }
    setIdeas((xs) => [data as Idea, ...xs]);
  }, [toast]);

  const updateIdea = useCallback((id: string, patch: Partial<Idea>) => {
    setIdeas((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    return run(sb().from("cc_ideas").update(patch).eq("id", id));
  }, [run]);

  const model = useMemo(() => buildModel(areas, tasks, routines, logs, ideas), [areas, tasks, routines, logs, ideas]);

  return { model, loaded, error, reload: load, addTask, updateTask, deleteTask, logRoutine, saveRoutine, deleteRoutine, addIdea, updateIdea };
}

export type CC = ReturnType<typeof useComando>;
