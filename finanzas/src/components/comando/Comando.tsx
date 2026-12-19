"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb, errorText } from "@/lib/supabase";
import {
  addDays, dayOf, dayPlan, areaFlat, missedItems, doneRecent, mins, hhmm, rangeLabel, parseQuick, areaPending, describeRoutine, dueLabel, hoyGroups, inMode, longToday, missedLabel, hourLabel,
  nextMonday, shortDate, today, todoGroups, weekStats, recomendaciones, areaLabel, remindLabel, atLocal, ymd, DIAS_CORTOS, DIAS_NOMBRE,
  type Area, type Freq, type Item, type Mode, type Model, type Routine, type Task,
} from "@/lib/comando";
import { contenidoDelDia, saludo } from "@/lib/comando-dia";
import { useComando, type CC } from "./useComando";
import { Recordatorios } from "./Recordatorios";
import { Asistente, MicIcon } from "./Asistente";

type Tab = "hola" | "todo" | "hoy" | "ideas" | `a:${string}`;

// ======================================================================
//  Entrada: sesión (la misma de JH Finanzas) y pantalla
// ======================================================================
export function Comando() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [bar, setBar] = useState<"abajo" | "arriba">("abajo");

  useEffect(() => {
    try { if (localStorage.getItem("cc-theme") === "light") setTheme("light"); if (localStorage.getItem("cc-bar") === "arriba") setBar("arriba"); } catch {}
    sb().auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    document.body.style.background = theme === "light" ? "#F7F6F3" : "#0C0D10";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#F7F6F3" : "#0C0D10");
  }, [theme]);

  const toggleBar = () => setBar((b) => { const n = b === "abajo" ? "arriba" : "abajo"; try { localStorage.setItem("cc-bar", n); } catch {} return n; });
  const toggleTheme = () => setTheme((t) => { const n = t === "dark" ? "light" : "dark"; try { localStorage.setItem("cc-theme", n); } catch {} return n; });

  return (
    <div className="cc" data-theme={theme} data-bar={bar}>
      {session === undefined ? <div className="cc-center"><div className="cc-spin" /></div>
        : session === null ? <Login />
        : <App theme={theme} toggleTheme={toggleTheme} bar={bar} toggleBar={toggleBar} />}
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false); if (error) setErr(errorText(error));
  };
  return (
    <form className="cc-center cc-login" onSubmit={submit}>
      <div className="cc-logo">JH</div>
      <h1>JH Comando</h1>
      <p className="cc-muted">Entra con el mismo correo y contraseña de JH Finanzas.</p>
      <label>Correo<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      {err && <p className="cc-err">{err}</p>}
      <button className="cc-btn primary big" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}

// ======================================================================
//  App
// ======================================================================
function App({ theme, toggleTheme, bar, toggleBar }: { theme: string; toggleTheme: () => void; bar: string; toggleBar: () => void }) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((m: string) => {
    setToastMsg(m); if (toastT.current) clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);
  const cc = useComando(true, toast);
  const m = cc.model;

  const [tab, setTabState] = useState<Tab>("hola");
  const [mode, setMode] = useState<Mode>("trabajo"); // Hoy siempre abre en Trabajo
  const [todoMode, setTodoMode] = useState<Mode>("todo"); // To-do abre con todo, dividido por área
  const [todoView, setTodoViewState] = useState<"area" | "fecha">("area");
  useEffect(() => { try { if (localStorage.getItem("cc-todo-view") === "fecha") setTodoViewState("fecha"); } catch {} }, []);
  const setTodoView = (v: "area" | "fecha") => { setTodoViewState(v); try { localStorage.setItem("cc-todo-view", v); } catch {} };
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [routineSheet, setRoutineSheet] = useState<{ id?: string; area?: string; title?: string } | null>(null);
  const [asis, setAsis] = useState<null | { listen: boolean }>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => { try { const t = localStorage.getItem("cc-tab") as Tab | null; if (t) setTabState(t); } catch {} }, []);
  const setTab = (t: Tab) => { setTabState(t); setOpenTask(null); try { localStorage.setItem("cc-tab", t); } catch {} window.scrollTo({ top: 0 }); };
  useEffect(() => {
    const el = tabsRef.current?.querySelector('[aria-selected="true"]') as HTMLElement | null;
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [tab, cc.loaded]);

  const t = today();
  const filter = useCallback((area: string) => inMode(m, area, mode), [m, mode]);
  const counts = useMemo(() => {
    const g = todoGroups(m, (a) => inMode(m, a, todoMode), t);
    const h = hoyGroups(m, filter, t);
    const c: Record<string, number> = {
      todo: g.vencidas.length + g.semana.length + g.siguiente.length,
      hoy: h.pendientes.length + h.rutinas.length,
      ideas: m.ideas.filter((i) => i.status === "nueva").length,
    };
    m.areas.forEach((a) => (c["a:" + a.id] = areaPending(m, a.id, t)));
    return c;
  }, [m, filter, todoMode, t]);

  const areaTab = tab.startsWith("a:") ? tab.slice(2) : null;
  const task = openTask ? m.tasks.find((x) => x.id === openTask) ?? null : null;

  const complete = (it: Item, e: React.MouseEvent) => {
    if (it.kind === "task") {
      const done = it.task.status !== "hecha";
      if (done) confetti(e);
      cc.updateTask(it.task.id, { status: done ? "hecha" : "pendiente", done_at: done ? new Date().toISOString() : null });
    } else {
      const done = !m.done.has(it.routine.id + "|" + it.date);
      if (done) confetti(e);
      cc.logRoutine(it.routine.id, it.date, done);
    }
  };
  const openItem = (it: Item) => { if (it.kind === "task") setOpenTask(it.task.id); else setRoutineSheet({ id: it.routine.id }); };
  const rename = (it: Item, title: string) => {
    if (it.kind === "task") cc.updateTask(it.task.id, { title });
    else cc.saveRoutine({ id: it.routine.id, title });
    toast("Nombre guardado");
  };
  const rowProps = { m, onCheck: complete, onOpen: openItem, onRename: rename };

  return (
    <>
      <div className="cc-wrap">
        <Header m={m} />
        {tab !== "ideas" && <QuickAdd m={m} defaultArea={areaTab} cc={cc} toast={toast} onRoutine={(title, area) => setRoutineSheet({ title, area })} onVoice={() => setAsis({ listen: true })} />}
      </div>
      <nav className="cc-tabs" ref={tabsRef} role="tablist">
        <TabBtn id="hola" tab={tab} setTab={setTab}>Hola</TabBtn>
        <TabBtn id="todo" tab={tab} setTab={setTab} n={counts.todo}>To-do</TabBtn>
        <TabBtn id="hoy" tab={tab} setTab={setTab} n={counts.hoy}>Hoy</TabBtn>
        {m.areas.map((a) => (
          <TabBtn key={a.id} id={`a:${a.id}`} tab={tab} setTab={setTab} n={counts["a:" + a.id]} color={a.color}>{areaLabel(a)}</TabBtn>
        ))}
        <TabBtn id="ideas" tab={tab} setTab={setTab} n={counts.ideas}>Ideas</TabBtn>
      </nav>
      <main className="cc-wrap cc-main">
        {!cc.loaded ? <div className="cc-center small"><div className="cc-spin" /></div>
          : cc.error ? <p className="cc-err">{cc.error}</p>
          : tab === "hola" ? <Hola m={m} counts={counts} go={setTab} theme={theme} toggleTheme={toggleTheme} toast={toast} bar={bar} toggleBar={toggleBar} />
          : tab === "todo" ? <TodoView m={m} mode={todoMode} setMode={setTodoMode} view={todoView} setView={setTodoView} rowProps={rowProps} />
          : tab === "hoy" ? <HoyView m={m} mode={mode} setMode={setMode} rowProps={rowProps} cc={cc} toast={toast} />
          : tab === "ideas" ? <IdeasView m={m} cc={cc} toast={toast} />
          : areaTab && m.areaById[areaTab] ? <AreaView area={m.areaById[areaTab]} m={m} rowProps={rowProps} onNewRoutine={() => setRoutineSheet({ area: areaTab })} onRoutine={(id) => setRoutineSheet({ id })} />
          : <p className="cc-empty">Esta área ya no existe.</p>}
      </main>
      {task && <TaskSheet task={task} m={m} cc={cc} onClose={() => setOpenTask(null)} toast={toast} />}
      {routineSheet && <RoutineSheet init={routineSheet} m={m} cc={cc} onClose={() => setRoutineSheet(null)} toast={toast} />}
      {asis && <Asistente m={m} cc={cc} toast={toast} autoListen={asis.listen} onClose={() => setAsis(null)} />}
      {toastMsg && <div className="cc-toast" role="status">{toastMsg}</div>}
    </>
  );
}

function TabBtn({ id, tab, setTab, n, color, children }: { id: Tab; tab: Tab; setTab: (t: Tab) => void; n?: number; color?: string; children: React.ReactNode }) {
  return (
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
      {color && <i className="cc-dot" style={{ background: color }} />}
      {children}
      {n ? <span className="cc-count">{n}</span> : null}
    </button>
  );
}

// ======================================================================
//  Cabecera: fecha, semana, % y racha
// ======================================================================
function Header({ m }: { m: Model }) {
  const w = weekStats(m);
  const max = Math.max(5, ...w.days.map((d) => d.n));
  const R = 22, C = 2 * Math.PI * R;
  return (
    <header className="cc-head">
      <div className="cc-headtop">
        <div>
          <p className="cc-kicker">JH Comando</p>
          <h1 className="cc-date">{longToday()}</h1>
        </div>
        <div className="cc-ring" aria-label={`${w.pct}% de la semana`}>
          <svg viewBox="0 0 56 56" width="56" height="56">
            <circle cx="28" cy="28" r={R} className="cc-ring-bg" />
            <circle cx="28" cy="28" r={R} className="cc-ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - w.pct / 100)} transform="rotate(-90 28 28)" />
          </svg>
          <b>{w.pct}%</b>
        </div>
      </div>
      <div className="cc-week">
        <div className="cc-dots">
          {w.days.map((d, i) => (
            <div key={d.date} className={"cc-day" + (d.isToday ? " today" : "") + (d.future ? " future" : "")} title={`${d.n} hechas`}>
              <span className="cc-daydot"><i style={{ height: `${d.n ? Math.max(18, (d.n / max) * 100) : 0}%` }} /></span>
              <small>{DIAS_CORTOS[(i + 1) % 7]}</small>
            </div>
          ))}
        </div>
        <div className="cc-streak"><b>{w.streak}</b><small>{w.streak === 1 ? "día seguido" : "días seguidos"}</small></div>
      </div>
    </header>
  );
}

// ======================================================================
//  Caja rápida para agregar
// ======================================================================
function QuickAdd({ m, defaultArea, cc, toast, onRoutine, onVoice }: { m: Model; defaultArea: string | null; cc: CC; toast: (s: string) => void; onRoutine: (title: string, area: string) => void; onVoice: () => void }) {
  const [text, setText] = useState("");
  const [area, setArea] = useState<string>("");
  const [due, setDue] = useState("");
  const [hora, setHora] = useState("");
  const [important, setImportant] = useState(false);
  const [focus, setFocus] = useState(false);
  const boxRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (defaultArea) setArea(defaultArea); }, [defaultArea]);
  useEffect(() => { if (!area && m.areas[0]) setArea(m.areas[0].id); }, [m.areas, area]);
  const expanded = focus || text.length > 0;

  const [ignore, setIgnore] = useState(false);
  const parsed = useMemo(() => (text.trim() && !ignore ? parseQuick(text) : null), [text, ignore]);
  const auto = parsed && parsed.label && !due ? parsed : null;
  useEffect(() => { if (!text) setIgnore(false); }, [text]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = (auto ? auto.title : text).trim();
    if (!title || !area) return;
    const d = auto ? auto.due : due || null;
    const h = auto ? auto.time : due && hora ? hora : null;
    const r = await cc.addTask({ area, title, due: d, due_time: h, end_time: auto?.end ?? null, important });
    if (r) {
      toast(h ? `Agregada${auto ? " · " + auto.label : ""}, te aviso 30 minutos antes` : important && d ? `Agregada. Te aviso ese día a las 8:00 a. m.` : `Agregada a ${areaLabel(m.areaById[area]) || "la lista"}`);
      setText(""); setDue(""); setHora(""); setImportant(false); setIgnore(false);
    }
  };
  return (
    <form ref={boxRef} className={"cc-quick" + (expanded ? " open" : "")} onSubmit={submit}
      onFocus={() => setFocus(true)} onBlur={(e) => { if (!boxRef.current?.contains(e.relatedTarget as Node)) setFocus(false); }}>
      <div className="cc-quickrow">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Agregar… (ej.: mañana a las 3, de 3 a 5)" enterKeyHint="done" aria-label="Nueva tarea" />
        <button type="button" className="cc-mic" onClick={onVoice} aria-label="Hablar con el asistente"><MicIcon /></button>
        <button className="cc-add" disabled={!text.trim()} aria-label="Agregar">+</button>
      </div>
      {auto && (
        <div className="cc-parsed">
          <span>{auto.label}</span>
          <button type="button" className="cc-link" onClick={() => setIgnore(true)}>No es fecha</button>
        </div>
      )}
      {expanded && (
        <div className="cc-quickmore">
          <div className="cc-chips scroll">
            {m.areas.map((a) => (
              <button type="button" key={a.id} className="cc-chip" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>
                <i className="cc-dot" style={{ background: a.color }} />{areaLabel(a)}
              </button>
            ))}
          </div>
          <div className="cc-quickfoot">
            <label className="cc-datefield">
              <span>Fecha</span>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            {due && (
              <label className="cc-datefield">
                <span>Hora</span>
                <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
              </label>
            )}
            <button type="button" className="cc-chip" onClick={() => setDue(t0())}>Hoy</button>
            <button type="button" className="cc-chip" onClick={() => setDue(addDays(t0(), 1))}>Mañana</button>
            <button type="button" className="cc-chip" aria-pressed={important} onClick={() => setImportant(!important)}>Importante</button>
            <button type="button" className="cc-link" onClick={() => { onRoutine(text.trim(), area); setText(""); }}>Se repite</button>
          </div>
        </div>
      )}
    </form>
  );
}
const t0 = () => today();

// ======================================================================
//  Filas
// ======================================================================
interface RowProps { m: Model; onCheck: (it: Item, e: React.MouseEvent) => void; onOpen: (it: Item) => void; onRename: (it: Item, title: string) => void }

function Row({ it, m, onCheck, onOpen, onRename, showArea = true }: { it: Item; showArea?: boolean } & RowProps) {
  const [editing, setEditing] = useState(false);
  const area = m.areaById[it.area];
  let done = false, title = "", meta: React.ReactNode[] = [];
  if (it.kind === "task") {
    const x = it.task;
    done = x.status === "hecha";
    title = x.title;
    if (x.due && !done) { const d = dueLabel(x.due); meta.push(<span key="d" className={"cc-due" + (d.late ? " late" : d.today ? " today" : "")}>{d.text}{x.due_time ? " · " + rangeLabel(x.due_time, x.end_time) : ""}</span>); }
    if (done && x.done_at) { const d = dayOf(x.done_at)!; meta.push(<span key="dn">{d === today() ? "Hecha hoy" : d === addDays(today(), -1) ? "Hecha ayer" : `Hecha el ${shortDate(d)}`}</span>); }
    if (x.important && !done) meta.push(<span key="i" className="cc-badge imp">Importante</span>);
    if (x.remind_at && !done && !x.reminded_at && !x.due_time && new Date(x.remind_at).getTime() > Date.now()) meta.push(<span key="ra" className="cc-remind">Aviso {remindLabel(x.remind_at)}</span>);
    if (x.status === "en_progreso") meta.push(<span key="p" className="cc-badge prog">En progreso</span>);
    if (x.is_next && !done && x.status !== "en_progreso") meta.push(<span key="n" className="cc-badge">Siguiente</span>);
    if (x.subtasks.length) meta.push(<span key="s">{x.subtasks.filter((s) => s.done).length}/{x.subtasks.length} pasos</span>);
  } else {
    done = m.done.has(it.routine.id + "|" + it.date);
    title = it.routine.title;
    meta.push(<span key="r" className="cc-badge rut">Rutina</span>);
    if (it.missed) meta.push(<span key="m" className="cc-due late">{missedLabel(it.date)}{it.more ? ` · y ${it.more} más` : ""}</span>);
  }
  return (
    <li className={"cc-row" + (done ? " done" : "")}>
      <button className="cc-check" onClick={(e) => onCheck(it, e)} aria-label={done ? "Marcar pendiente" : "Marcar hecha"} style={{ ["--c" as string]: area?.color }}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
      </button>
      {editing ? (
        <RowTitleEdit initial={title} onDone={(v) => { setEditing(false); if (v && v !== title) onRename(it, v); }} />
      ) : (
        <button className="cc-rowbody" onClick={() => onOpen(it)}>
          <span className="cc-title">{title}</span>
          <span className="cc-meta">
            {showArea && <span className="cc-tag"><i className="cc-dot" style={{ background: area?.color ?? "#888" }} />{areaLabel(area) || it.area}</span>}
            {meta}
          </span>
        </button>
      )}
    </li>
  );
}

function RowTitleEdit({ initial, onDone }: { initial: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => { const el = ref.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  useEffect(() => { const el = ref.current; if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }, [v]);
  const finish = () => { if (done.current) return; done.current = true; onDone(v.replace(/\s+/g, " ").trim()); };
  return (
    <div className="cc-rowedit">
      <textarea ref={ref} rows={1} value={v} aria-label="Nombre de la tarea" onChange={(e) => setV(e.target.value)} onBlur={finish}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(); } if (e.key === "Escape") { done.current = true; onDone(""); } }} />
      <button className="cc-link" onMouseDown={(e) => e.preventDefault()} onClick={finish}>Listo</button>
    </div>
  );
}

function Section({ title, items, rp, showArea = true, hint, dot }: { title: string; items: Item[]; rp: RowProps; showArea?: boolean; hint?: string; dot?: string }) {
  if (!items.length) return null;
  return (
    <section className="cc-sec">
      <h2 className={"cc-sectitle" + (dot ? " area" : "")}>{dot && <i className="cc-dot" style={{ background: dot }} />}{title}<span>{items.length}</span></h2>
      {hint && <p className="cc-hint">{hint}</p>}
      <ul className="cc-list">{items.map((it) => <Row key={it.key} it={it} {...rp} showArea={showArea} />)}</ul>
    </section>
  );
}

function DoneSection({ items, rp, title = "Hecho en los últimos 7 días", showArea = true }: { items: Item[]; rp: RowProps; title?: string; showArea?: boolean }) {
  if (!items.length) return null;
  return (
    <section className="cc-sec cc-donesec">
      <h2 className="cc-sectitle">{title}<span>{items.length}</span></h2>
      <ul className="cc-list">{items.map((it) => <Row key={it.key} it={it} {...rp} showArea={showArea} />)}</ul>
    </section>
  );
}

function ModeSwitch({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  const opts: [Mode, string][] = [["trabajo", "Trabajo"], ["despues", "Después del trabajo"], ["todo", "Todo"]];
  return (
    <div className="cc-seg" role="radiogroup">
      {opts.map(([k, v]) => <button key={k} role="radio" aria-checked={mode === k} onClick={() => setMode(k)}>{v}</button>)}
    </div>
  );
}

// ======================================================================
//  To-do
// ======================================================================
function TodoBlock({ m, kind, rp }: { m: Model; kind: "trabajo" | "personal" | "todo"; rp: RowProps }) {
  const f = (a: string) => kind === "todo" || (m.areaById[a]?.kind ?? "trabajo") === kind;
  const g = todoGroups(m, f);
  const empty = !g.vencidas.length && !g.semana.length && !g.siguiente.length;
  return (
    <>
      <Section title="Vencidas" items={g.vencidas} rp={rp} />
      <Section title="Hoy y próximos 7 días" items={g.semana} rp={rp} />
      <Section title="Siguiente" items={g.siguiente} rp={rp} hint="Lo que marcaste para atacar después, sin fecha cercana." />
      {empty && <p className="cc-empty">Nada urgente aquí. Revisa las áreas o marca algo como “Siguiente”.</p>}
      <DoneSection items={g.hechas} rp={rp} />
    </>
  );
}

function workDayDone(m: Model) {
  const h = hoyGroups(m, (a) => (m.areaById[a]?.kind ?? "trabajo") === "trabajo");
  return h.pendientes.length + h.rutinas.length === 0 && h.hechas.length > 0;
}

function WorkDone({ setMode }: { setMode: (m: Mode) => void }) {
  return (
    <div className="cc-banner">
      <p>Día de trabajo listo. Ahora lo personal.</p>
      <button className="cc-btn" onClick={() => setMode("despues")}>Ver lo personal</button>
    </div>
  );
}

function TodoByArea({ m, kind, rp }: { m: Model; kind: "trabajo" | "personal"; rp: RowProps }) {
  const areas = m.areas.filter((a) => a.kind === kind);
  let any = false;
  const blocks = areas.map((a) => {
    const g = todoGroups(m, (x) => x === a.id);
    const items = [...g.vencidas, ...g.semana, ...g.siguiente];
    if (!items.length) return null;
    any = true;
    return <Section key={a.id} title={a.name} dot={a.color} items={items} rp={rp} showArea={false} />;
  });
  const hechas = doneRecentFor(m, kind);
  return (
    <>
      {blocks}
      {!any && <p className="cc-empty">Nada urgente aquí. Revisa las áreas o marca algo como “Siguiente”.</p>}
      <DoneSection items={hechas} rp={rp} />
    </>
  );
}
function doneRecentFor(m: Model, kind: "trabajo" | "personal") {
  return todoGroups(m, (a) => (m.areaById[a]?.kind ?? "trabajo") === kind).hechas;
}

function TodoView({ m, mode, setMode, view, setView, rowProps }: { m: Model; mode: Mode; setMode: (m: Mode) => void; view: "area" | "fecha"; setView: (v: "area" | "fecha") => void; rowProps: RowProps }) {
  const Block = view === "area" ? TodoByArea : TodoBlock;
  return (
    <>
      <ModeSwitch mode={mode} setMode={setMode} />
      <div className="cc-viewsw">
        <button aria-pressed={view === "area"} onClick={() => setView("area")}>Por área</button>
        <button aria-pressed={view === "fecha"} onClick={() => setView("fecha")}>Por fecha</button>
      </div>
      <Recos m={m} />
      {mode === "trabajo" && workDayDone(m) && <WorkDone setMode={setMode} />}
      {mode === "todo" ? (
        <>
          <Block m={m} kind="trabajo" rp={rowProps} />
          <div className="cc-divider"><span>Después del trabajo</span></div>
          <Block m={m} kind="personal" rp={rowProps} />
        </>
      ) : <Block m={m} kind={mode === "trabajo" ? "trabajo" : "personal"} rp={rowProps} />}
    </>
  );
}

function Recos({ m }: { m: Model }) {
  const [open, setOpen] = useState(true);
  const r = recomendaciones(m);
  return (
    <section className="cc-recos">
      <button className="cc-recohead" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>Recomendaciones para hoy</span><span className="cc-muted">{open ? "Ocultar" : r.length}</span>
      </button>
      {open && (
        <ol>
          {r.map((x, i) => <li key={i}><b>{x.title}</b><p>{x.body}</p></li>)}
        </ol>
      )}
    </section>
  );
}

// ======================================================================
//  Hoy
// ======================================================================
const HOUR = 60; // px por hora en la línea de horas

function HoyView({ m, mode, setMode, rowProps, cc, toast }: { m: Model; mode: Mode; setMode: (m: Mode) => void; rowProps: RowProps; cc: CC; toast: (s: string) => void }) {
  const t = today();
  const [day, setDay] = useState(t);
  const [nuevo, setNuevo] = useState<number | null>(null);
  const filter = (a: string) => inMode(m, a, mode);
  const p = dayPlan(m, day, filter);
  return (
    <>
      <DayStrip m={m} day={day} setDay={setDay} filter={filter} />
      <ModeSwitch mode={mode} setMode={setMode} />
      {mode === "trabajo" && day === t && workDayDone(m) && <WorkDone setMode={setMode} />}
      {p.atrasado.length > 0 && <Fold title="Atrasado" items={p.atrasado} rp={rowProps} late open={p.atrasado.length <= 3} />}
      <section className="cc-sec">
        <h2 className="cc-sectitle">Sin hora<span>{p.sinHora.length || ""}</span></h2>
        {p.sinHora.length
          ? <ul className="cc-list">{p.sinHora.map((it) => <Row key={it.key} it={it} {...rowProps} />)}</ul>
          : <p className="cc-hint">Nada pendiente sin hora para {day === t ? "hoy" : "este día"}.</p>}
      </section>
      <Timeline m={m} day={day} events={p.eventos} rp={rowProps} onNew={setNuevo} />
      <Fold title={day === t ? "Hecho hoy" : "Hecho"} items={p.hechas} rp={rowProps} />
      {nuevo !== null && <EventSheet m={m} cc={cc} toast={toast} day={day} start={nuevo} onClose={() => setNuevo(null)} />}
    </>
  );
}

/** Los próximos 7 días, para mirar la agenda de cualquier día */
function DayStrip({ m, day, setDay, filter }: { m: Model; day: string; setDay: (d: string) => void; filter: (a: string) => boolean }) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  return (
    <div className="cc-daystrip">
      {days.map((d) => {
        const p = dayPlan(m, d, filter);
        const n = p.eventos.filter((x) => x.status !== "hecha").length + p.sinHora.length + p.atrasado.length;
        const dt = new Date(d + "T12:00:00");
        return (
          <button key={d} aria-pressed={d === day} onClick={() => setDay(d)} className={d === t ? "today" : ""}>
            <small>{d === t ? "Hoy" : DIAS_CORTOS[dt.getDay()]}</small>
            <b>{dt.getDate()}</b>
            <i style={{ opacity: n ? 1 : 0 }} />
          </button>
        );
      })}
    </div>
  );
}

interface Placed { task: Task; s: number; e: number; col: number; cols: number }
function placeEvents(evs: Task[]): Placed[] {
  const out: Placed[] = [];
  let cluster: Placed[] = [], cols: number[] = [], end = -1;
  const close = () => { cluster.forEach((c) => (c.cols = cols.length)); out.push(...cluster); cluster = []; cols = []; };
  for (const task of evs) {
    const s = mins(task.due_time!);
    let e = task.end_time ? mins(task.end_time) : s + 60;
    if (e <= s) e = s + 30;
    if (s >= end) { close(); end = -1; }
    let col = cols.findIndex((c) => c <= s);
    if (col < 0) { col = cols.length; cols.push(e); } else cols[col] = e;
    cluster.push({ task, s, e, col, cols: 0 });
    end = Math.max(end, e);
  }
  close();
  return out;
}

function Timeline({ m, day, events, rp, onNew }: { m: Model; day: string; events: Task[]; rp: RowProps; onNew: (min: number) => void }) {
  const placed = placeEvents(events);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(i); }, []);
  const isToday = day === today();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let h0 = 7, h1 = 21;
  placed.forEach((p) => { h0 = Math.min(h0, Math.floor(p.s / 60)); h1 = Math.max(h1, Math.ceil(p.e / 60)); });
  if (isToday) { h0 = Math.min(h0, Math.floor(nowMin / 60)); h1 = Math.max(h1, Math.ceil((nowMin + 1) / 60)); }
  h1 = Math.min(24, h1);
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const y = (min: number) => ((min - h0 * 60) / 60) * HOUR;
  return (
    <section className="cc-sec">
      <h2 className="cc-sectitle">Con hora<span>{events.length || ""}</span></h2>
      <p className="cc-hint">Toca una hora vacía para poner algo de tal hora a tal hora.</p>
      <div className="cc-tl" style={{ height: hours.length * HOUR }}>
        {hours.map((h) => (
          <button key={h} className="cc-tlslot" style={{ top: y(h * 60), height: HOUR }} onClick={() => onNew(h * 60)} aria-label={`Agregar a las ${hourLabel(h + ":00")}`}>
            <span>{h === 12 ? "12 p. m." : `${h % 12 || 12} ${h < 12 ? "a. m." : "p. m."}`}</span>
          </button>
        ))}
        {isToday && nowMin >= h0 * 60 && nowMin <= h1 * 60 && <div className="cc-tlnow" style={{ top: y(nowMin) }}><i /></div>}
        {placed.map((p) => {
          const area = m.areaById[p.task.area];
          const done = p.task.status === "hecha";
          const it: Item = { kind: "task", key: p.task.id, task: p.task, area: p.task.area };
          const hgt = Math.max(30, y(p.e) - y(p.s) - 3);
          return (
            <div key={p.task.id} className={"cc-ev" + (done ? " done" : "") + (hgt < 46 ? " short" : hgt < 70 ? " mid" : "")}
              style={{ top: y(p.s) + 1, height: hgt, left: `calc(var(--tlgut) + (100% - var(--tlgut)) * ${p.col / p.cols})`, width: `calc((100% - var(--tlgut)) / ${p.cols} - 4px)`, ["--c" as string]: area?.color ?? "#888" }}>
              <button className="cc-check sm" onClick={(e) => rp.onCheck(it, e)} aria-label={done ? "Marcar pendiente" : "Marcar hecha"} style={{ ["--c" as string]: area?.color }}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
              </button>
              <button className="cc-evbody" onClick={() => rp.onOpen(it)}>
                <b>{p.task.title}</b>
                <small>{rangeLabel(p.task.due_time!, p.task.end_time)} · {areaLabel(area)}</small>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Crear un evento desde la línea de horas: de tal hora a tal hora */
function EventSheet({ m, cc, toast, day, start, onClose }: { m: Model; cc: CC; toast: (s: string) => void; day: string; start: number; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [area, setArea] = useState(() => { try { return localStorage.getItem("cc-ev-area") || m.areas[0]?.id || ""; } catch { return m.areas[0]?.id || ""; } });
  const [ini, setIni] = useState(hhmm(start));
  const [fin, setFin] = useState(hhmm(start + 60));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !area) return;
    const r = await cc.addTask({ area, title: title.trim(), due: day, due_time: ini, end_time: fin && fin > ini ? fin : null });
    try { localStorage.setItem("cc-ev-area", area); } catch {}
    if (r) { toast(`Agendado: ${rangeLabel(ini + ":00", fin > ini ? fin + ":00" : null)}, te aviso 30 minutos antes`); onClose(); }
  };
  return (
    <Sheet onClose={onClose}>
      <form onSubmit={save} className="cc-evform">
        <p className="cc-kicker">{day === today() ? "Hoy" : shortDate(day)}</p>
        <input autoFocus className="cc-evtitle" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="¿Qué vas a hacer?" enterKeyHint="done" />
        <div className="cc-inline wrap">
          <label className="cc-datefield"><span>De</span><input type="time" value={ini} onChange={(e) => { const v = e.target.value; const d = mins(fin) - mins(ini); setIni(v); if (v) setFin(hhmm(Math.min(23 * 60 + 59, mins(v) + Math.max(15, d)))); }} /></label>
          <label className="cc-datefield"><span>Hasta</span><input type="time" value={fin} onChange={(e) => setFin(e.target.value)} /></label>
        </div>
        <div className="cc-chips scroll">
          {m.areas.map((a) => (
            <button type="button" key={a.id} className="cc-chip" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>
              <i className="cc-dot" style={{ background: a.color }} />{areaLabel(a)}
            </button>
          ))}
        </div>
        <button className="cc-btn primary big" disabled={!title.trim()}>Agendar</button>
      </form>
    </Sheet>
  );
}

/** Lista que se abre y se cierra, sin cuadro (rutinas, hechas) */
function Fold({ title, items, rp, showArea = true, late = false, open: open0 = false }: { title: string; items: Item[]; rp: RowProps; showArea?: boolean; late?: boolean; open?: boolean }) {
  const [open, setOpen] = useState(open0);
  if (!items.length) return null;
  return (
    <section className={"cc-sec" + (late ? " cc-latesec" : " cc-donesec")}>
      <button className="cc-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{title}</span><span className="cc-muted">{items.length} {open ? "▴" : "▾"}</span>
      </button>
      {open && <ul className="cc-list">{items.map((it) => <Row key={it.key} it={it} {...rp} showArea={showArea} />)}</ul>}
    </section>
  );
}

// ======================================================================
//  Área
// ======================================================================
function AreaView({ area, m, rowProps, onNewRoutine, onRoutine }: { area: Area; m: Model; rowProps: RowProps; onNewRoutine: () => void; onRoutine: (id: string) => void }) {
  const [sort, setSortState] = useState<"recientes" | "fecha">("recientes");
  const [rutOpen, setRutOpen] = useState(false);
  useEffect(() => { try { if (localStorage.getItem("cc-area-sort") === "fecha") setSortState("fecha"); } catch {} }, []);
  const setSort = (v: "recientes" | "fecha") => { setSortState(v); try { localStorage.setItem("cc-area-sort", v); } catch {} };
  const items = areaFlat(m, area.id, sort);
  const hechas = doneRecent(m, (a) => a === area.id);
  const atrasadas = missedItems(m).filter((i) => i.area === area.id);
  const routines = m.routines.filter((r) => r.area === area.id);
  return (
    <>
      <div className="cc-areahead">
        <h2><i className="cc-dot big" style={{ background: area.color }} />{area.name}</h2>
        <span className="cc-muted">{items.length + atrasadas.length} pendientes</span>
      </div>
      <div className="cc-viewsw">
        <button aria-pressed={sort === "recientes"} onClick={() => setSort("recientes")}>Lo último primero</button>
        <button aria-pressed={sort === "fecha"} onClick={() => setSort("fecha")}>Por fecha</button>
      </div>
      {items.length
        ? <ul className="cc-list">{items.map((it) => <Row key={it.key} it={it} {...rowProps} showArea={false} />)}</ul>
        : <p className="cc-empty">No hay pendientes en {area.name}.</p>}
      <Fold title="Rutinas atrasadas" items={atrasadas} rp={rowProps} showArea={false} late open />
      <section className="cc-sec cc-donesec">
        <button className="cc-fold" onClick={() => setRutOpen(!rutOpen)} aria-expanded={rutOpen}>
          <span>Rutinas</span><span className="cc-muted">{routines.length} {rutOpen ? "▴" : "▾"}</span>
        </button>
        {rutOpen && (
          <>
            <ul className="cc-list">
              {routines.map((r) => (
                <li key={r.id} className={"cc-row" + (r.active ? "" : " paused")}>
                  <span className="cc-rutic" aria-hidden><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3" /></svg></span>
                  <button className="cc-rowbody" onClick={() => onRoutine(r.id)}>
                    <span className="cc-title">{r.title}</span>
                    <span className="cc-meta"><span>{describeRoutine(r)}</span>{!r.active && <span className="cc-badge">En pausa</span>}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button className="cc-btn ghost" onClick={onNewRoutine}>Nueva rutina</button>
          </>
        )}
      </section>
      <Fold title="Hecho en los últimos 7 días" items={hechas} rp={rowProps} showArea={false} />
    </>
  );
}

// ======================================================================
//  Hola
// ======================================================================
function Hola({ m, counts, go, theme, toggleTheme, toast, bar, toggleBar }: { m: Model; counts: Record<string, number>; go: (t: Tab) => void; theme: string; toggleTheme: () => void; toast: (s: string) => void; bar: string; toggleBar: () => void }) {
  const c = contenidoDelDia();
  const g = todoGroups(m, () => true);
  const hw = hoyGroups(m, (a) => (m.areaById[a]?.kind ?? "trabajo") === "trabajo");
  const hp = hoyGroups(m, (a) => m.areaById[a]?.kind === "personal");
  const nW = hw.pendientes.length + hw.rutinas.length, nP = hp.pendientes.length + hp.rutinas.length;
  return (
    <div className="cc-hola">
      <p className="cc-hello">{saludo()}, Julián.</p>
      <p className="cc-frase">{c.frase}</p>
      <div className="cc-summary">
        <button onClick={() => go("hoy")}><b>{nW}</b><span>de trabajo para hoy</span></button>
        <button onClick={() => go("hoy")}><b>{nP}</b><span>personales para hoy</span></button>
        <button onClick={() => go("todo")} className={g.vencidas.length ? "late" : ""}><b>{g.vencidas.length}</b><span>vencidas</span></button>
      </div>
      <Recos m={m} />
      <article className="cc-card">
        <h3>Consejo del día</h3>
        <p>{c.consejo}</p>
      </article>
      <article className="cc-card">
        <h3>Palabra nueva</h3>
        <p className="cc-word">{c.palabra[0]}</p>
        <p>{c.palabra[1]}</p>
      </article>
      <article className="cc-card">
        <h3>Cita</h3>
        <blockquote>{c.cita[0]}</blockquote>
        <p className="cc-muted">{c.cita[1]}</p>
      </article>
      <article className="cc-card soft">
        <h3>Desde el chat</h3>
        <p>Dile a Claude “agrégalo a mi lista” y aparece aquí en segundos, sin recargar.</p>
        <p className="cc-muted">{counts.ideas ? `Tienes ${counts.ideas} ${counts.ideas === 1 ? "idea" : "ideas"} sin decidir.` : "Las ideas sueltas van en la pestaña Ideas."}</p>
      </article>
      <Recordatorios toast={toast} />
      <div className="cc-settings">
        <button className="cc-btn ghost" onClick={toggleBar}>{bar === "abajo" ? "Pestañas arriba" : "Pestañas abajo"}</button>
        <button className="cc-btn ghost" onClick={toggleTheme}>{theme === "dark" ? "Usar modo claro" : "Usar modo oscuro"}</button>
        <a className="cc-btn ghost" href="/">Abrir JH Finanzas</a>
      </div>
    </div>
  );
}

// ======================================================================
//  Ideas
// ======================================================================
function IdeasView({ m, cc, toast }: { m: Model; cc: CC; toast: (s: string) => void }) {
  const [text, setText] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const [showGone, setShowGone] = useState(false);
  const nuevas = m.ideas.filter((i) => i.status === "nueva");
  const soltadas = m.ideas.filter((i) => i.status === "soltada");
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); const v = text.trim(); if (!v) return;
    await cc.addIdea(v); setText(""); toast("Idea guardada");
  };
  const toTask = async (id: string, text: string, area: string) => {
    const r = await cc.addTask({ area, title: text, due: null });
    if (r) { cc.updateIdea(id, { status: "tarea", area }); setPicking(null); toast(`Ahora es tarea en ${m.areaById[area]?.name}`); }
  };
  return (
    <>
      <form className="cc-ideabox" onSubmit={save}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Anota la idea. Decides después." rows={2}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(e); } }} />
        <button className="cc-btn primary" disabled={!text.trim()}>Guardar idea</button>
      </form>
      {!nuevas.length && <p className="cc-empty">No hay ideas sin decidir.</p>}
      <ul className="cc-ideas">
        {nuevas.map((i) => (
          <li key={i.id} className="cc-idea">
            <p>{i.text}</p>
            <small className="cc-muted">{shortDate(i.created_at.slice(0, 10))}</small>
            {picking === i.id ? (
              <div className="cc-chips">
                {m.areas.map((a) => (
                  <button key={a.id} className="cc-chip" onClick={() => toTask(i.id, i.text, a.id)}><i className="cc-dot" style={{ background: a.color }} />{areaLabel(a)}</button>
                ))}
                <button className="cc-link" onClick={() => setPicking(null)}>Cancelar</button>
              </div>
            ) : (
              <div className="cc-ideaact">
                <button className="cc-btn" onClick={() => setPicking(i.id)}>Volverla tarea</button>
                <button className="cc-btn ghost" onClick={() => { cc.updateIdea(i.id, { status: "soltada" }); toast("Idea soltada"); }}>Dejarla ir</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {soltadas.length > 0 && (
        <section className="cc-sec">
          <button className="cc-link" onClick={() => setShowGone(!showGone)}>{showGone ? "Ocultar" : "Ver"} ideas que dejaste ir ({soltadas.length})</button>
          {showGone && (
            <ul className="cc-ideas gone">
              {soltadas.map((i) => (
                <li key={i.id} className="cc-idea"><p>{i.text}</p><button className="cc-link" onClick={() => cc.updateIdea(i.id, { status: "nueva" })}>Recuperar</button></li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

// ======================================================================
//  Hoja de una tarea
// ======================================================================
function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", k); };
  }, [onClose]);
  return (
    <>
      <div className="cc-backdrop" onClick={onClose} />
      <div className="cc-sheet" role="dialog" aria-modal="true">
        <div className="cc-grab" />
        <button className="cc-close" onClick={onClose} aria-label="Cerrar">
          <svg viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
        {children}
      </div>
    </>
  );
}

function TaskSheet({ task, m, cc, onClose, toast }: { task: Task; m: Model; cc: CC; onClose: () => void; toast: (s: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due ?? "");
  const [hora, setHora] = useState(task.due_time?.slice(0, 5) ?? "");
  const [area, setArea] = useState(task.area);
  const [notes, setNotes] = useState(task.notes);
  const [newSub, setNewSub] = useState("");
  const [armed, setArmed] = useState(false);
  const [moving, setMoving] = useState(false);
  useEffect(() => { setNotes(task.notes); }, [task.notes]);
  const a = m.areaById[task.area];
  const done = task.status === "hecha";
  const t = today();

  const move = (d: string, label: string) => { cc.updateTask(task.id, { due: d }); toast(`Pasó a ${label}`); onClose(); };
  const subs = task.subtasks;
  const setSubs = (s: typeof subs) => cc.updateTask(task.id, { subtasks: s });

  return (
    <Sheet onClose={onClose}>
      <div className="cc-sheethead">
        <button className="cc-areabtn" onClick={() => setMoving(!moving)} aria-expanded={moving}>
          <i className="cc-dot" style={{ background: a?.color }} />{areaLabel(a) || task.area}
          <span className="cc-areabtn-act">{moving ? "Cerrar" : "Cambiar"}</span>
        </button>
        {task.due && <span className={"cc-due" + (!done && task.due < t ? " late" : "")}>{dueLabel(task.due).text}{task.due_time ? " · " + hourLabel(task.due_time) : ""}</span>}
      </div>
      {moving && (
        <div className="cc-movebox">
          <h3>Mover a</h3>
          <div className="cc-chips">
            {m.areas.map((x) => (
              <button key={x.id} className="cc-chip" aria-pressed={task.area === x.id}
                onClick={() => { if (x.id !== task.area) { cc.updateTask(task.id, { area: x.id }); toast(`Movida a ${x.name}`); } setMoving(false); }}>
                <i className="cc-dot" style={{ background: x.color }} />{areaLabel(x)}
              </button>
            ))}
          </div>
        </div>
      )}
      {!edit ? (
        <>
          <TitleEdit task={task} cc={cc} toast={toast} done={done} />
          <textarea className="cc-notes" value={notes} placeholder="Detalle, contexto, números…" rows={3}
            onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== task.notes && cc.updateTask(task.id, { notes })} />
          {task.tip && (
            <div className="cc-tip">
              <h3>Cómo hacerlo</h3>
              <p>{task.tip}</p>
            </div>
          )}
          {!done && <WhenBox task={task} cc={cc} toast={toast} />}
          {!done && <RemindBox task={task} cc={cc} toast={toast} />}
          <div className="cc-subs">
            <h3>Sub-tareas</h3>
            <ul>
              {subs.map((s, i) => (
                <li key={i} className={s.done ? "done" : ""}>
                  <button className="cc-check small" onClick={() => setSubs(subs.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} aria-label="Marcar paso">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
                  </button>
                  <span>{s.t}</span>
                  <button className="cc-x" onClick={() => setSubs(subs.filter((_, j) => j !== i))} aria-label="Quitar paso">
                    <svg viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l8 8M14 6l-8 8" /></svg>
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); const v = newSub.trim(); if (!v) return; setSubs([...subs, { t: v, done: false }]); setNewSub(""); }}>
              <input value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="Agregar un paso" enterKeyHint="done" />
            </form>
          </div>
          {!done && (
            <div className="cc-actions">
              <button className="cc-btn" onClick={() => move(addDays(t, 1), "mañana")}>Mañana</button>
              <button className="cc-btn" onClick={() => move(nextMonday(t), "la próxima semana")}>La próxima semana</button>
              <button className="cc-btn" aria-pressed={task.status === "en_progreso"}
                onClick={() => cc.updateTask(task.id, { status: task.status === "en_progreso" ? "pendiente" : "en_progreso" })}>
                {task.status === "en_progreso" ? "Quitar en progreso" : "En progreso"}
              </button>
              <button className="cc-btn" onClick={() => { setTitle(task.title); setDue(task.due ?? ""); setHora(task.due_time?.slice(0, 5) ?? ""); setArea(task.area); setEdit(true); }}>Editar</button>
              <button className="cc-btn" aria-pressed={task.is_next} onClick={() => cc.updateTask(task.id, { is_next: !task.is_next })}>
                {task.is_next ? "Quitar Siguiente" : "Siguiente"}
              </button>
              <button className="cc-btn" aria-pressed={task.important} onClick={() => cc.updateTask(task.id, { important: !task.important })}>
                {task.important ? "Quitar importante" : "Importante"}
              </button>
            </div>
          )}
          <div className="cc-sheetfoot">
            <button className="cc-btn primary big" onClick={(e) => {
              if (!done) confetti(e);
              cc.updateTask(task.id, { status: done ? "pendiente" : "hecha", done_at: done ? null : new Date().toISOString() });
              if (!done) onClose();
            }}>{done ? "Volver a pendiente" : "Marcar hecha"}</button>
            <button className={"cc-link danger" + (armed ? " armed" : "")} onClick={() => { if (!armed) { setArmed(true); return; } cc.deleteTask(task.id); toast("Tarea borrada"); onClose(); }}>
              {armed ? "Toca otra vez para borrar" : "Borrar tarea"}
            </button>
          </div>
        </>
      ) : (
        <form className="cc-form" onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; cc.updateTask(task.id, { title: title.trim(), due: due || null, due_time: due && hora ? hora : null, area }); setEdit(false); toast("Guardado"); }}>
          <label>Nombre<input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
          <label>Fecha límite
            <div className="cc-inline"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} />{due && <button type="button" className="cc-link" onClick={() => { setDue(""); setHora(""); }}>Sin fecha</button>}</div>
          </label>
          {due && (
            <label>Hora (solo si es una cita)
              <div className="cc-inline"><input type="time" value={hora} onChange={(e) => setHora(e.target.value)} />{hora && <button type="button" className="cc-link" onClick={() => setHora("")}>Sin hora</button>}</div>
              <span className="cc-hint" style={{ margin: 0 }}>Te aviso 30 minutos antes.</span>
            </label>
          )}
          <div className="cc-field"><span>Área</span>
            <div className="cc-chips">{m.areas.map((x) => <button type="button" key={x.id} className="cc-chip" aria-pressed={area === x.id} onClick={() => setArea(x.id)}><i className="cc-dot" style={{ background: x.color }} />{areaLabel(x)}</button>)}</div>
          </div>
          <div className="cc-sheetfoot row">
            <button type="button" className="cc-btn ghost" onClick={() => setEdit(false)}>Cancelar</button>
            <button className="cc-btn primary">Guardar</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

/** El nombre se cambia tocándolo: se guarda al salir del campo o con Enter */
function TitleEdit({ task, cc, toast, done }: { task: Task; cc: CC; toast: (s: string) => void; done: boolean }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(task.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!editing) setV(task.title); }, [task.title, editing]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.height = "auto"; el.style.height = el.scrollHeight + "px";
  }, [v, editing]);
  useEffect(() => { if (editing) { const el = ref.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); } }, [editing]);
  const save = () => {
    const t = v.replace(/\s+/g, " ").trim();
    setEditing(false);
    if (!t) { setV(task.title); return; }
    if (t !== task.title) { cc.updateTask(task.id, { title: t }); toast("Nombre guardado"); }
  };
  if (!editing) return (
    <div className="cc-titlerow">
      <h2 className={"cc-sheettitle" + (done ? " done" : "")} onClick={() => setEditing(true)}>{task.title}</h2>
      <button className="cc-pencil" onClick={() => setEditing(true)} aria-label="Editar el nombre">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 3.5l3 3L7 16H4v-3z" /></svg>
      </button>
    </div>
  );
  return (
    <div className="cc-titleedit">
      <textarea ref={ref} rows={1} value={v} aria-label="Nombre de la tarea" className="cc-sheettitle"
        onChange={(e) => setV(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />
      <button className="cc-btn primary" onMouseDown={(e) => e.preventDefault()} onClick={save}>Guardar nombre</button>
    </div>
  );
}

/** Fecha y hora de la tarea, a la vista: la hora es para citas y avisa 30 minutos antes */
function WhenBox({ task, cc, toast }: { task: Task; cc: CC; toast: (s: string) => void }) {
  const [hora, setHora] = useState(task.due_time?.slice(0, 5) ?? "");
  const [fin, setFin] = useState(task.end_time?.slice(0, 5) ?? "");
  const pend = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendF = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setHora(task.due_time?.slice(0, 5) ?? ""); }, [task.due_time]);
  useEffect(() => { setFin(task.end_time?.slice(0, 5) ?? ""); }, [task.end_time]);
  const saveHora = (h: string) => {
    setHora(h);
    if (!h) { setFin(""); cc.updateTask(task.id, { due_time: null, end_time: null }); return; }
    // si no tenía fecha, la hora es para hoy
    cc.updateTask(task.id, { due_time: h, due: task.due ?? today() });
    toast(`Hora: ${hourLabel(h + ":00")}, te aviso 30 minutos antes`);
  };
  const saveFin = (f: string) => {
    if (f && hora && f <= hora) { toast("La hora de fin tiene que ser después del inicio."); return; }
    cc.updateTask(task.id, { end_time: f || null });
  };
  const quitarFecha = () => {
    if (pend.current) clearTimeout(pend.current);
    if (pendF.current) clearTimeout(pendF.current);
    setHora(""); setFin("");
    cc.updateTask(task.id, { due: null, due_time: null, end_time: null, remind_at: null });
    toast("Sin fecha. Sigue en la lista del negocio.");
  };
  return (
    <div className="cc-whenbox">
      <h3>Fecha y hora</h3>
      <div className="cc-inline wrap">
        <label className="cc-datefield"><span>Fecha</span>
          <input type="date" value={task.due ?? ""} onChange={(e) => cc.updateTask(task.id, { due: e.target.value || null, ...(e.target.value ? {} : { due_time: null, end_time: null }) })} />
        </label>
        <label className="cc-datefield"><span>De</span>
          <input type="time" value={hora} onChange={(e) => { const v = e.target.value; setHora(v); if (pend.current) clearTimeout(pend.current); pend.current = setTimeout(() => { if (v !== (task.due_time?.slice(0, 5) ?? "")) saveHora(v); }, 900); }} />
        </label>
        {hora && (
          <label className="cc-datefield"><span>Hasta</span>
            <input type="time" value={fin} onChange={(e) => { const v = e.target.value; setFin(v); if (pendF.current) clearTimeout(pendF.current); pendF.current = setTimeout(() => { if (v !== (task.end_time?.slice(0, 5) ?? "")) saveFin(v); }, 900); }} />
          </label>
        )}
      </div>
      <div className="cc-inline wrap" style={{ marginTop: 8 }}>
        {hora && <button className="cc-link" onClick={() => { if (pend.current) clearTimeout(pend.current); saveHora(""); }}>Quitar hora</button>}
        {task.due && <button className="cc-link" onClick={quitarFecha}>Quitar fecha</button>}
      </div>
      <p className="cc-hint" style={{ margin: "4px 0 0" }}>{task.due_time ? "Te aviso 30 minutos antes. Sale en la línea de horas de Hoy." : task.due ? "Si quitas la fecha, la tarea sigue en su negocio, sin día." : "Sin fecha: está en la lista de su negocio."}</p>
    </div>
  );
}

function RemindBox({ task, cc, toast }: { task: Task; cc: CC; toast: (s: string) => void }) {
  const [custom, setCustom] = useState(false);
  const [val, setVal] = useState("");
  const t = today();
  const set = (iso: string | null) => {
    cc.updateTask(task.id, { remind_at: iso, reminded_at: null });
    toast(iso ? `Te aviso ${remindLabel(iso)}` : "Recordatorio quitado");
    setCustom(false);
  };
  const now = new Date();
  const opts: [string, string][] = [["En 1 hora", new Date(now.getTime() + 3600e3).toISOString()]];
  if (now.getHours() < 17) opts.push(["Hoy 6 p. m.", atLocal(t, "18:00")]);
  opts.push(["Mañana 8 a. m.", atLocal(addDays(t, 1), "08:00")]);
  if (task.due && task.due > addDays(t, 1)) opts.push([`El día (${shortDate(task.due)})`, atLocal(task.due, "08:00")]);
  const pending = task.remind_at && !task.reminded_at;
  return (
    <div className="cc-remindbox">
      <h3>Recordarme</h3>
      {pending && <p className="cc-remindnow">Te aviso {remindLabel(task.remind_at!)} <button className="cc-link" onClick={() => set(null)}>Quitar</button></p>}
      {!custom ? (
        <div className="cc-chips">
          {opts.map(([l, iso]) => <button key={l} className="cc-chip" onClick={() => set(iso)}>{l}</button>)}
          <button className="cc-chip" onClick={() => { setVal(ymd(new Date()) + "T" + String(Math.min(23, now.getHours() + 2)).padStart(2, "0") + ":00"); setCustom(true); }}>Otra hora</button>
        </div>
      ) : (
        <div className="cc-inline">
          <input type="datetime-local" value={val} onChange={(e) => setVal(e.target.value)} />
          <button className="cc-btn primary" onClick={() => val && set(new Date(val).toISOString())}>Listo</button>
        </div>
      )}
    </div>
  );
}

// ======================================================================
//  Hoja de una rutina (nueva o existente)
// ======================================================================
function RoutineSheet({ init, m, cc, onClose, toast }: { init: { id?: string; area?: string; title?: string }; m: Model; cc: CC; onClose: () => void; toast: (s: string) => void }) {
  const ex = init.id ? m.routines.find((r) => r.id === init.id) : undefined;
  const [title, setTitle] = useState(ex?.title ?? init.title ?? "");
  const [area, setArea] = useState(ex?.area ?? init.area ?? m.areas[0]?.id ?? "");
  const [notes, setNotes] = useState(ex?.notes ?? "");
  const [freq, setFreq] = useState<Freq>(ex?.freq ?? "semanal");
  const [days, setDays] = useState<number[]>(ex?.days?.length ? ex.days : [new Date().getDay()]);
  const [every, setEvery] = useState(ex?.every_weeks ?? 1);
  const [monthDay, setMonthDay] = useState(ex?.month_day ?? new Date().getDate());
  const [nth, setNth] = useState(ex?.nth ?? 1);
  const [weekday, setWeekday] = useState(ex?.weekday ?? 5);
  const [armed, setArmed] = useState(false);
  if (init.id && !ex) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (freq === "semanal" && !days.length) { toast("Elige al menos un día"); return; }
    const r: Partial<Routine> = { id: ex?.id, title: title.trim(), area, notes, freq, days: freq === "semanal" ? days : [], every_weeks: freq === "semanal" ? every : 1,
      month_day: freq === "mes_dia" ? monthDay : null, nth: freq === "mes_nth" ? nth : null, weekday: freq === "mes_nth" ? weekday : null };
    const ok = await cc.saveRoutine(r);
    if (ok) { toast(ex ? "Rutina guardada" : "Rutina creada"); onClose(); }
  };
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Sheet onClose={onClose}>
      <form className="cc-form" onSubmit={save}>
        <h2 className="cc-sheettitle">{ex ? "Rutina" : "Nueva rutina"}</h2>
        {ex && <p className="cc-muted">{describeRoutine(ex)}{!ex.active ? " · en pausa" : ""}</p>}
        <label>Qué hay que hacer<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Subir historias" /></label>
        <div className="cc-field"><span>Área</span>
          <div className="cc-chips">{m.areas.map((x) => <button type="button" key={x.id} className="cc-chip" aria-pressed={area === x.id} onClick={() => setArea(x.id)}><i className="cc-dot" style={{ background: x.color }} />{areaLabel(x)}</button>)}</div>
        </div>
        <div className="cc-field"><span>Se repite</span>
          <div className="cc-chips">
            {([["diaria", "Todos los días"], ["semanal", "Ciertos días"], ["mes_dia", "Un día del mes"], ["mes_nth", "Ej.: primer viernes"]] as [Freq, string][]).map(([k, v]) => (
              <button type="button" key={k} className="cc-chip" aria-pressed={freq === k} onClick={() => setFreq(k)}>{v}</button>
            ))}
          </div>
        </div>
        {freq === "semanal" && (
          <>
            <div className="cc-weekpick">
              {order.map((d) => (
                <button type="button" key={d} aria-pressed={days.includes(d)} aria-label={DIAS_NOMBRE[d]}
                  onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{DIAS_CORTOS[d]}</button>
              ))}
            </div>
            <div className="cc-chips">
              <button type="button" className="cc-chip" aria-pressed={every === 1} onClick={() => setEvery(1)}>Cada semana</button>
              <button type="button" className="cc-chip" aria-pressed={every === 2} onClick={() => setEvery(2)}>Cada 2 semanas</button>
            </div>
          </>
        )}
        {freq === "mes_dia" && (
          <label>Día del mes<input type="number" inputMode="numeric" min={1} max={31} value={monthDay} onChange={(e) => setMonthDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))} /></label>
        )}
        {freq === "mes_nth" && (
          <div className="cc-inline">
            <select value={nth} onChange={(e) => setNth(Number(e.target.value))} aria-label="Cuál">
              <option value={1}>Primer</option><option value={2}>Segundo</option><option value={3}>Tercer</option><option value={4}>Cuarto</option><option value={-1}>Último</option>
            </select>
            <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} aria-label="Día">
              {order.map((d) => <option key={d} value={d}>{DIAS_NOMBRE[d]}</option>)}
            </select>
            <span className="cc-muted">del mes</span>
          </div>
        )}
        <label>Nota<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></label>
        <p className="cc-hint">Si un día se te pasa, queda en To-do como “pendiente del …” hasta que la marques.</p>
        <div className="cc-sheetfoot">
          <button className="cc-btn primary big">{ex ? "Guardar" : "Crear rutina"}</button>
          {ex && (
            <div className="cc-inline spread">
              <button type="button" className="cc-link" onClick={() => { cc.saveRoutine({ id: ex.id, active: !ex.active }); toast(ex.active ? "Rutina en pausa" : "Rutina activa"); onClose(); }}>
                {ex.active ? "Poner en pausa" : "Volver a activar"}
              </button>
              <button type="button" className={"cc-link danger" + (armed ? " armed" : "")} onClick={() => { if (!armed) { setArmed(true); return; } cc.deleteRoutine(ex.id); toast("Rutina borrada"); onClose(); }}>
                {armed ? "Toca otra vez para borrar" : "Borrar rutina"}
              </button>
            </div>
          )}
        </div>
      </form>
    </Sheet>
  );
}

// ======================================================================
//  Confeti
// ======================================================================
function confetti(e: React.MouseEvent) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const x = e.clientX || window.innerWidth / 2, y = e.clientY || window.innerHeight / 2;
  const box = document.createElement("div");
  box.className = "cc-confetti";
  const colors = ["#E5484D", "#F2A43A", "#5B8DEF", "#3FBF8A", "#A07CE8", "#C9A24B"];
  for (let i = 0; i < 18; i++) {
    const s = document.createElement("i");
    const ang = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 60;
    s.style.left = x + "px"; s.style.top = y + "px";
    s.style.background = colors[i % colors.length];
    s.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    s.style.setProperty("--dy", Math.sin(ang) * dist - 30 + "px");
    s.style.setProperty("--r", Math.random() * 360 + "deg");
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 900);
}
