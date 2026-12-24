"use client";

// JH Comando · asistente: le dices (hablando o escribiendo) lo que tienes que hacer
// y te propone el día con horas, un resumen y consejos. Tú decides qué se agrega.
import { useEffect, useRef, useState } from "react";
import { sb } from "@/lib/supabase";
import { areaLabel, mins, rangeLabel, shortDate, today, type Model } from "@/lib/comando";
import { cleanPlan, planContext, planLocal, type Plan, type PlanItem } from "@/lib/comando-plan";
import type { CC } from "./useComando";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SR = any;
const getSR = (): SR | null => (typeof window === "undefined" ? null : (window as SR).SpeechRecognition || (window as SR).webkitSpeechRecognition || null);

export function Asistente({ m, cc, toast, onClose, autoListen }: { m: Model; cc: CC; toast: (s: string) => void; onClose: () => void; autoListen?: boolean }) {
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const rec = useRef<SR | null>(null);
  const base = useRef("");
  const canListen = !!getSR();

  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    if (autoListen && canListen) start();
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", k); try { rec.current?.abort(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function start() {
    const C = getSR();
    if (!C) return;
    try { rec.current?.abort(); } catch {}
    const r = new C();
    r.lang = "es-CO"; r.continuous = true; r.interimResults = true;
    base.current = text ? text.replace(/\s*$/, " ") : "";
    r.onresult = (e: SR) => {
      let fin = "", mid = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t; else mid += t;
      }
      setText((base.current + fin).replace(/\s+/g, " ").trimStart());
      setInterim(mid);
    };
    r.onerror = (e: SR) => {
      setListening(false); setInterim("");
      if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Sin permiso del micrófono. Usa el micrófono del teclado para dictar.");
    };
    r.onend = () => { setListening(false); setInterim(""); };
    rec.current = r;
    try { r.start(); setListening(true); } catch { setListening(false); }
  }
  function stop() { try { rec.current?.stop(); } catch {} setListening(false); }

  async function organizar() {
    if (listening) stop();
    const said = text.trim();
    if (!said) { toast("Primero dime o escribe lo que tienes que hacer."); return; }
    setBusy(true); setAviso(null);
    let p: Plan | null = null;
    try {
      const { data: ses } = await sb().auth.getSession();
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${ses.session?.access_token ?? ""}` },
        body: JSON.stringify({ text: said, context: planContext(m, today(), new Date(), plan) }),
      });
      const data = await res.json();
      if (data?.plan) p = cleanPlan(m, data.plan);
      else if (data?.error === "sin_clave") setAviso("Plan hecho sin IA (todavía no está activada). Igual te organizo lo que dijiste.");
      else if (data?.error) setAviso(data.error + " Te dejo un plan básico.");
    } catch {
      setAviso("No pude hablar con la IA (¿sin internet?). Te dejo un plan básico.");
    }
    if (!p) p = planLocal(m, said);
    setPlan(p); setSkip(new Set()); setBusy(false);
  }

  async function aplicar() {
    if (!plan) return;
    let nuevas = 0, movidas = 0;
    for (const [i, it] of plan.items.entries()) {
      if (skip.has(i)) continue;
      if (it.existing_id) {
        await cc.updateTask(it.existing_id, { due: it.day, due_time: it.start, end_time: it.start ? it.end : null });
        movidas++;
      } else {
        await cc.addTask({ area: it.area, title: it.title, due: it.day, due_time: it.start, end_time: it.start ? it.end : null, notes: it.note && it.note !== "Hueco libre" ? it.note : "" });
        nuevas++;
      }
    }
    toast(`Listo: ${nuevas} ${nuevas === 1 ? "nueva" : "nuevas"}${movidas ? `, ${movidas} con hora nueva` : ""}.`);
    onClose();
  }

  const n = plan ? plan.items.length - skip.size : 0;
  return (
    <>
      <div className="cc-backdrop" onClick={onClose} />
      <aside className="cc-asis" role="dialog" aria-modal="true" aria-label="Asistente">
        <header className="cc-asishead">
          <div><p className="cc-kicker">Asistente</p><h2>Organiza tu día</h2></div>
          <button className="cc-close static" onClick={onClose} aria-label="Cerrar">
            <svg viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
          </button>
        </header>

        <div className="cc-asisbody">
          <div className={"cc-voicebox" + (listening ? " on" : "")}>
            <textarea value={text + (interim ? (text ? " " : "") + interim : "")} onChange={(e) => { setText(e.target.value); setInterim(""); }} rows={5}
              placeholder="Ej.: Hoy debo llamar a Mauricio, cobrar lo de la Honda a las 11, grabar el video de 3 a 5 y comprar el regalo de Alejandra." />
            <div className="cc-voicefoot">
              {canListen ? (
                <button className={"cc-mic big" + (listening ? " on" : "")} onClick={listening ? stop : start} aria-label={listening ? "Parar" : "Hablar"}>
                  <MicIcon />
                </button>
              ) : null}
              <span className="cc-muted">{listening ? "Te escucho… toca para parar" : canListen ? "Toca y habla" : "Toca el micrófono del teclado para dictar"}</span>
              {text && !listening && <button className="cc-link" onClick={() => { setText(""); setPlan(null); }}>Borrar</button>}
            </div>
          </div>
          <button className="cc-btn primary big" onClick={organizar} disabled={busy || !text.trim()}>{busy ? "Pensando…" : plan ? "Volver a organizar" : "Organizar mi día"}</button>

          {aviso && <p className="cc-asisnote">{aviso}</p>}

          {plan && (
            <div className="cc-plan">
              <p className="cc-planres">{plan.resumen}</p>
              {plan.consejos.length > 0 && <ul className="cc-plantips">{plan.consejos.map((c, i) => <li key={i}>{c}</li>)}</ul>}
              <PlanPreview m={m} plan={plan} skip={skip} />
              <ul className="cc-list cc-planlist">
                {plan.items.map((it, i) => (
                  <li key={i} className={"cc-row" + (skip.has(i) ? " off" : "")}>
                    <button className="cc-check" aria-pressed={!skip.has(i)} onClick={() => setSkip((s) => { const x = new Set(s); if (x.has(i)) x.delete(i); else x.add(i); return x; })}
                      style={{ ["--c" as string]: m.areaById[it.area]?.color }} aria-label={skip.has(i) ? "Incluir" : "No incluir"}>
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
                    </button>
                    <div className="cc-rowbody">
                      <span className="cc-title">{it.title}</span>
                      <span className="cc-meta">
                        <span className="cc-tag"><i className="cc-dot" style={{ background: m.areaById[it.area]?.color }} />{areaLabel(m.areaById[it.area])}</span>
                        <span className="cc-due">{it.day === today() ? "Hoy" : shortDate(it.day)}{it.start ? " · " + rangeLabel(it.start + ":00", it.end ? it.end + ":00" : null) : " · sin hora"}</span>
                        {it.existing_id && <span className="cc-badge">Ya estaba</span>}
                      </span>
                      {it.note && it.note !== "Hueco libre" && <span className="cc-hint" style={{ margin: 0 }}>{it.note}</span>}
                    </div>
                  </li>
                ))}
              </ul>
              {plan.items.length > 0 && <button className="cc-btn primary big" onClick={aplicar} disabled={!n}>Agregar al día ({n})</button>}
              <p className="cc-hint">¿Quieres cambiar algo? Dilo arriba (“pasa el taller para la tarde”) y toca Volver a organizar.</p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export function MicIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
}

/** Vista del día propuesto: lo que ya tenías en gris y lo nuevo en color */
function PlanPreview({ m, plan, skip }: { m: Model; plan: Plan; skip: Set<number> }) {
  const day = plan.items.find((x) => x.start)?.day ?? today();
  const mine = plan.items.filter((x, i) => !skip.has(i) && x.start && x.day === day);
  const ids = new Set(plan.items.map((x) => x.existing_id).filter(Boolean));
  const ya = m.tasks.filter((x) => x.due === day && x.due_time && x.status !== "hecha" && !ids.has(x.id));
  type Ev = { k: string; title: string; s: number; e: number; color: string; old: boolean; col: number; cols: number; label: string };
  const evs: Ev[] = [
    ...ya.map((x) => { const s = mins(x.due_time!); return { k: x.id, title: x.title, s, e: x.end_time ? mins(x.end_time) : s + 60, color: m.areaById[x.area]?.color ?? "#888", old: true, col: 0, cols: 1, label: rangeLabel(x.due_time!, x.end_time) }; }),
    ...mine.map((x: PlanItem, i) => { const s = mins(x.start!); return { k: "n" + i, title: x.title, s, e: x.end ? Math.max(mins(x.end), s + 15) : s + 60, color: m.areaById[x.area]?.color ?? "#888", old: false, col: 0, cols: 1, label: rangeLabel(x.start! + ":00", x.end ? x.end + ":00" : null) }; }),
  ].sort((a, b) => a.s - b.s);
  if (!evs.length) return null;
  // columnas cuando se cruzan
  let cluster: Ev[] = [], cols: number[] = [], end = -1;
  const close = () => { cluster.forEach((c) => (c.cols = cols.length)); cluster = []; cols = []; };
  for (const ev of evs) {
    if (ev.s >= end) { close(); end = -1; }
    let c = cols.findIndex((x) => x <= ev.s);
    if (c < 0) { c = cols.length; cols.push(ev.e); } else cols[c] = ev.e;
    ev.col = c; cluster.push(ev); end = Math.max(end, ev.e);
  }
  close();
  const H = 44;
  const h0 = Math.floor(Math.min(...evs.map((e) => e.s)) / 60), h1 = Math.min(24, Math.ceil(Math.max(...evs.map((e) => e.e)) / 60));
  const y = (n: number) => ((n - h0 * 60) / 60) * H;
  return (
    <div className="cc-planprev">
      <p className="cc-kicker">{day === today() ? "Así quedaría hoy" : `Así quedaría el ${shortDate(day)}`}</p>
      <div className="cc-tl mini" style={{ height: (h1 - h0) * H }}>
        {Array.from({ length: h1 - h0 }, (_, i) => h0 + i).map((h) => (
          <div key={h} className="cc-tlslot" style={{ top: y(h * 60), height: H }}><span>{h === 12 ? "12 p. m." : `${h % 12 || 12} ${h < 12 ? "a. m." : "p. m."}`}</span></div>
        ))}
        {evs.map((ev) => (
          <div key={ev.k} className={"cc-ev" + (ev.old ? " old" : " new") + (y(ev.e) - y(ev.s) < 40 ? " short" : "")}
            style={{ top: y(ev.s) + 1, height: Math.max(24, y(ev.e) - y(ev.s) - 3), left: `calc(var(--tlgut) + (100% - var(--tlgut)) * ${ev.col / ev.cols})`, width: `calc((100% - var(--tlgut)) / ${ev.cols} - 4px)`, ["--c" as string]: ev.color }}>
            <div className="cc-evbody"><b>{ev.title}</b><small>{ev.label}{ev.old ? " · ya lo tenías" : ""}</small></div>
          </div>
        ))}
      </div>
    </div>
  );
}

