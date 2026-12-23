"use client";

import { useEffect, useRef, useState } from "react";
import { useData } from "@/lib/store";
import { sb, errorText } from "@/lib/supabase";
import { amountToInput, formatTyping, money, parseAmount } from "@/lib/format";
import { Sheet, toast } from "./ui";
import { IMic } from "./Icons";

type Tipo = "gasto" | "ingreso" | "transferencia" | "pago_deuda" | "prestamo_deuda";
interface Item {
  on: boolean;
  tipo: Tipo;
  fecha: string;
  montoText: string;
  account_id: string | null;
  to_account_id: string | null;
  business_id: string | null;
  category_id: string | null;
  debt_id: string | null;
  descripcion: string;
  duda: string | null;
}

const TIPO_LABEL: Record<Tipo, string> = {
  gasto: "Gasto",
  ingreso: "Ingreso",
  transferencia: "Transferencia",
  pago_deuda: "Pago / abono de deuda",
  prestamo_deuda: "Préstamo (suma a deuda)",
};

/* Reconocimiento de voz del navegador (Safari lo trae como webkitSpeechRecognition) */
type SR = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const getSR = (): (new () => SR) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export function VoiceButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="fab mic" onClick={() => setOpen(true)} aria-label="Registrar por voz"><IMic size={22} /></button>
      <Sheet open={open} onClose={() => setOpen(false)} full title="Registrar por voz">
        {open && <VoiceBody onDone={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function VoiceBody({ onDone }: { onDone: () => void }) {
  const { accounts, businesses, categories, debts, accById, settings, session, bump } = useData();
  const [texto, setTexto] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [phase, setPhase] = useState<"input" | "loading" | "review">("input");
  const [items, setItems] = useState<Item[]>([]);
  const [resumen, setResumen] = useState("");
  const [preguntas, setPreguntas] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rec = useRef<SR | null>(null);
  const canListen = !!getSR();

  useEffect(() => () => rec.current?.stop(), []);

  const toggleMic = () => {
    if (listening) { rec.current?.stop(); return; }
    const C = getSR();
    if (!C) return;
    const r = new C();
    r.lang = "es-CO";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let fin = "", mid = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) fin += res[0].transcript; else mid += res[0].transcript;
      }
      if (fin) setTexto((t) => (t ? t.replace(/\s*$/, " ") : "") + fin.trim());
      setInterim(mid);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("El iPhone no dio permiso para el micrófono. Usa el micrófono del teclado (abajo a la derecha del teclado).");
    };
    r.onend = () => { setListening(false); setInterim(""); };
    rec.current = r;
    try { r.start(); setListening(true); setError(null); } catch { setError("No se pudo iniciar el micrófono. Usa el micrófono del teclado."); }
  };

  const entender = async () => {
    rec.current?.stop();
    const t = (texto + " " + interim).trim();
    if (!t) return;
    setPhase("loading");
    setError(null);
    try {
      const token = (await sb().auth.getSession()).data.session?.access_token ?? session?.access_token;
      const res = await fetch("/api/voz", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ texto: t }) });
      const data = await res.json().catch(() => ({ ok: false, error: "Respuesta inválida del servidor." }));
      if (!data.ok) { setError(data.error); setPhase("input"); return; }
      setResumen(data.resumen ?? "");
      setPreguntas(data.preguntas ?? []);
      setItems((data.movimientos as (Omit<Item, "on" | "montoText"> & { monto: number })[]).map((m) => ({
        ...m,
        on: m.monto > 0 && !!m.account_id,
        montoText: m.monto ? amountToInput(m.monto, accById(m.account_id)?.currency ?? "COP") : "",
      })));
      setPhase("review");
    } catch {
      setError("No hay conexión. Intenta otra vez.");
      setPhase("input");
    }
  };

  const set = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const rowFor = (it: Item) => {
    const acc = accById(it.account_id);
    if (!acc) return { error: "falta la cuenta" };
    const amount = parseAmount(it.montoText, acc.currency);
    if (!(amount > 0)) return { error: "falta el monto" };
    const base = { date: it.fecha, amount, account_id: acc.id, description: it.descripcion.trim() || null, status: "confirmed" as const, source: "voz" };
    if (it.tipo === "transferencia") {
      const to = accById(it.to_account_id);
      if (!to || to.id === acc.id) return { error: "falta la cuenta destino" };
      const toAmount = to.currency === acc.currency ? amount : acc.currency === "USD" ? Math.round(amount * settings.usd_rate) : Math.round((amount / settings.usd_rate) * 100) / 100;
      return { row: { ...base, kind: "transfer", to_account_id: to.id, to_amount: toAmount, business_id: null, category_id: null, fx_rate: acc.currency === "USD" || to.currency === "USD" ? settings.usd_rate : null } };
    }
    if (it.tipo === "pago_deuda" || it.tipo === "prestamo_deuda") {
      const d = debts.find((x) => x.id === it.debt_id);
      if (!d) return { error: "falta elegir la deuda" };
      const owed = d.direction === "owed";
      const kind = it.tipo === "pago_deuda" ? (owed ? "debt_in" : "debt_out") : owed ? "debt_out" : "debt_in";
      return { row: { ...base, kind, business_id: d.business_id, category_id: null, debt_id: d.id, debt_role: it.tipo === "pago_deuda" ? "payment" : "disbursement" } };
    }
    const biz = it.business_id ?? acc.business_id;
    return { row: { ...base, kind: it.tipo === "ingreso" ? "income" : "expense", business_id: biz, category_id: it.category_id, fx_rate: acc.currency === "USD" ? settings.usd_rate : null } };
  };

  const chosen = items.filter((x) => x.on);
  const problems = chosen.map((x) => rowFor(x).error).filter(Boolean);

  const guardar = async () => {
    const rows = chosen.map((x) => rowFor(x).row).filter((r): r is NonNullable<typeof r> => !!r);
    if (!rows.length || problems.length) return;
    setSaving(true);
    const { error: e } = await sb().from("transactions").insert(rows);
    setSaving(false);
    if (e) return toast(errorText(e));
    toast(rows.length === 1 ? "1 movimiento registrado" : `${rows.length} movimientos registrados`);
    bump();
    onDone();
  };

  if (phase === "loading") {
    return (
      <div className="empty" style={{ paddingTop: 60 }}>
        <div className="spinner" style={{ margin: "0 auto 18px" }} />
        <b>Entendiendo lo que contaste…</b>
        Esto puede tardar unos segundos.
      </div>
    );
  }

  if (phase === "input") {
    return (
      <div>
        <p className="muted small" style={{ marginTop: 0 }}>
          Cuéntame con tus palabras qué compraste, pagaste o te pagaron, con cuánto y de dónde salió la plata. Ej.: <i>“Ayer pagué 18 lucas de almuerzo en efectivo, y hoy le eché 50 mil de gasolina a la Honda con la tarjeta.”</i>
        </p>
        {canListen && (
          <button className={"btn voz-rec" + (listening ? " on" : "")} onClick={toggleMic} style={{ marginBottom: 12 }}>
            <IMic size={20} /> {listening ? "Escuchando… toca para parar" : "Tocar y hablar"}
          </button>
        )}
        <textarea
          className="input"
          style={{ height: 200 }}
          placeholder={canListen ? "Lo que digas aparece aquí. También puedes escribir o usar el micrófono del teclado." : "Toca aquí y usa el micrófono del teclado 🎙️ para hablar."}
          value={texto + (interim ? (texto ? " " : "") + interim : "")}
          onChange={(e) => { setTexto(e.target.value); setInterim(""); }}
        />
        {error && <div className="alert danger" style={{ marginTop: 12 }}>{error}</div>}
        <button className="btn" style={{ marginTop: 14 }} disabled={!(texto + interim).trim()} onClick={entender}>Entender y organizar</button>
        <p className="muted xsmall" style={{ textAlign: "center", marginTop: 12 }}>No se guarda nada hasta que tú lo confirmes.</p>
      </div>
    );
  }

  // --- revisión ---
  return (
    <div>
      {resumen && <div className="alert" style={{ marginBottom: 12 }}><span>{resumen}</span></div>}
      {preguntas.map((q, i) => <div key={i} className="voz-duda" style={{ marginBottom: 8 }}>❓ {q}</div>)}
      {!items.length && <div className="empty"><b>No encontré movimientos para registrar.</b>Vuelve a contarlo con montos y de dónde salió la plata.</div>}
      {items.map((it, i) => {
        const acc = accById(it.account_id);
        const cur = acc?.currency ?? "COP";
        const isDebt = it.tipo === "pago_deuda" || it.tipo === "prestamo_deuda";
        const biz = it.business_id ?? acc?.business_id ?? null;
        const cats = categories.filter((c) => c.business_id === biz && !c.archived && c.kind === (it.tipo === "ingreso" ? "income" : "expense"));
        const err = it.on ? rowFor(it).error : null;
        return (
          <div key={i} className={"voz-item" + (it.on ? "" : " off")}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <input type="checkbox" checked={it.on} onChange={(e) => set(i, { on: e.target.checked })} style={{ width: 22, height: 22, flex: "none" }} aria-label="Incluir" />
              <input className="input" style={{ height: 42, flex: 1 }} value={it.descripcion} onChange={(e) => set(i, { descripcion: e.target.value })} />
            </div>
            <div className="row2">
              <div>
                <span className="lbl">Tipo</span>
                <select className="input" style={{ height: 42 }} value={it.tipo} onChange={(e) => set(i, { tipo: e.target.value as Tipo })}>
                  {(Object.keys(TIPO_LABEL) as Tipo[]).map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
                </select>
              </div>
              <div>
                <span className="lbl">Monto {cur === "USD" ? "(USD)" : ""}</span>
                <input className="input num" style={{ height: 42 }} inputMode="decimal" value={it.montoText} placeholder="0" onChange={(e) => set(i, { montoText: formatTyping(e.target.value, cur) })} />
              </div>
            </div>
            <div className="row2">
              <div>
                <span className="lbl">{it.tipo === "transferencia" ? "Sale de" : it.tipo === "ingreso" ? "Entra a" : "Cuenta"}</span>
                <select className="input" style={{ height: 42 }} value={it.account_id ?? ""} onChange={(e) => set(i, { account_id: e.target.value || null })}>
                  <option value="">Elegir…</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div>
                <span className="lbl">Fecha</span>
                <input className="input" style={{ height: 42 }} type="date" value={it.fecha} onChange={(e) => set(i, { fecha: e.target.value })} />
              </div>
            </div>
            {it.tipo === "transferencia" ? (
              <div>
                <span className="lbl">Llega a</span>
                <select className="input" style={{ height: 42 }} value={it.to_account_id ?? ""} onChange={(e) => set(i, { to_account_id: e.target.value || null })}>
                  <option value="">Elegir…</option>
                  {accounts.filter((a) => a.id !== it.account_id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
            ) : isDebt ? (
              <div>
                <span className="lbl">Deuda</span>
                <select className="input" style={{ height: 42 }} value={it.debt_id ?? ""} onChange={(e) => set(i, { debt_id: e.target.value || null })}>
                  <option value="">Elegir…</option>
                  {debts.map((d) => <option key={d.id} value={d.id}>{d.person}{d.description ? ` · ${d.description}` : ""} ({d.direction === "owed" ? "me debe" : "le debo"} {money(d.remaining, d.currency)})</option>)}
                </select>
              </div>
            ) : (
              <div className="row2">
                <div>
                  <span className="lbl">Negocio</span>
                  <select className="input" style={{ height: 42 }} value={biz ?? ""} onChange={(e) => set(i, { business_id: e.target.value || null, category_id: null })}>
                    {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div>
                  <span className="lbl">Categoría</span>
                  <select className="input" style={{ height: 42 }} value={it.category_id ?? ""} onChange={(e) => set(i, { category_id: e.target.value || null })}>
                    <option value="">Sin categoría</option>
                    {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
            )}
            {it.duda && <div className="voz-duda">💡 {it.duda}</div>}
            {err && <div className="alert danger" style={{ marginTop: 8, padding: "8px 10px" }}>Revisa: {err}</div>}
          </div>
        );
      })}
      <button className="btn" disabled={!chosen.length || problems.length > 0 || saving} onClick={guardar}>
        {saving ? "Guardando…" : chosen.length === 1 ? "Guardar 1 movimiento" : `Guardar ${chosen.length} movimientos`}
      </button>
      <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => setPhase("input")}>Volver y corregir lo que dije</button>
    </div>
  );
}
