"use client";

import { useEffect, useState } from "react";
import { sb, errorText } from "@/lib/supabase";

// Llave pública para las notificaciones (la privada vive solo en Supabase)
const VAPID_PUBLIC = "BEP_8uT9vhojZN-_NWHnr-n7nSon1nXJReZDR1_soOCEPweP2RDwfGfB2d4Vtd8JkCRetromP42hQe3niExqGXY";

function keyBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type State = "cargando" | "instalar" | "nosoporta" | "bloqueado" | "apagado" | "activo";

function env() {
  const nav = navigator as unknown as { standalone?: boolean };
  return {
    ua: navigator.userAgent,
    standalone: window.matchMedia("(display-mode: standalone)").matches || !!nav.standalone,
    sw: "serviceWorker" in navigator,
    push: "PushManager" in window,
    notif: "Notification" in window,
    perm: "Notification" in window ? Notification.permission : "n/a",
    url: location.pathname,
  };
}

/** Guarda en la base qué pasó, para poder revisar desde el chat si algo falla */
async function log(step: string, extra: Record<string, unknown> = {}) {
  try { await sb().from("cc_push_log").insert({ info: { step, ...env(), ...extra } }); } catch {}
}

const errMsg = (e: unknown) => { const x = e as { name?: string; message?: string }; return [x?.name, x?.message].filter(Boolean).join(": ") || String(e); };

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("/comando-sw.js", { scope: "/comando" });
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("Se demoró demasiado: " + what)), ms))]);
}

export function Recordatorios({ toast }: { toast: (s: string) => void }) {
  const [state, setState] = useState<State>("cargando");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const e = env();
      const ios = /iphone|ipad|ipod/i.test(e.ua);
      if (!e.sw || !e.push || !e.notif) {
        const st: State = ios && !e.standalone ? "instalar" : "nosoporta";
        setState(st); log("revisar", { resultado: st }); return;
      }
      if (Notification.permission === "denied") { setState("bloqueado"); log("revisar", { resultado: "bloqueado" }); return; }
      try {
        const reg = await registerSW();
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await sb().from("cc_push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON() });
          setState("activo");
        } else setState("apagado");
      } catch (err) {
        setState("apagado"); log("revisar-error", { error: errMsg(err) });
      }
    })();
  }, []);

  const activar = async () => {
    setBusy(true); setError(null);
    let paso = "permiso";
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "bloqueado" : "apagado"); log("permiso", { resultado: perm }); return; }
      paso = "registrar";
      const reg = await registerSW();
      if (!reg) throw new Error("Este celular no permite preparar los avisos.");
      paso = "preparar";
      await withTimeout(navigator.serviceWorker.ready, 10000, "preparar el celular");
      paso = "suscribir";
      const old = await reg.pushManager.getSubscription();
      const sub = old ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
      paso = "guardar";
      const { error } = await sb().from("cc_push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON() });
      if (error) throw error;
      setState("activo");
      log("activado", {});
      paso = "prueba";
      await probar(true);
    } catch (e) {
      const msg = errMsg(e);
      setError(`No se pudo en el paso “${paso}”: ${errorText(e) || msg}`);
      log("error", { paso, error: msg });
    } finally { setBusy(false); }
  };

  const probar = async (silent = false) => {
    const { data, error } = await sb().functions.invoke("cc-push", { body: { test: true } });
    if (error || !data?.ok) { log("prueba-error", { error: error ? errMsg(error) : JSON.stringify(data) }); if (!silent) toast("No se pudo enviar la prueba. Intenta de nuevo."); return; }
    if (!silent) toast("Prueba enviada");
  };

  return (
    <article className="cc-card">
      <h3>Recordatorios</h3>
      {state === "cargando" && <p className="cc-muted">Revisando…</p>}
      {state === "instalar" && <p>Para recibir avisos, abre JH Comando desde el ícono de la pantalla de inicio (no desde Safari).</p>}
      {state === "nosoporta" && <p>Este iPhone no deja recibir avisos de esta app. Revisa que el iPhone esté actualizado (iOS 16.4 o más nuevo) y que la abras desde el ícono de la pantalla de inicio.</p>}
      {state === "bloqueado" && <p>Las notificaciones están bloqueadas. Actívalas en Ajustes → Notificaciones → JH Comando, y vuelve a abrir la app.</p>}
      {state === "apagado" && (
        <>
          <p>Te aviso en el celular lo importante: las citas 30 minutos antes, lo importante el día que vence a las 8:00 a. m. y un resumen cada mañana a las 7:00 con los pagos del día.</p>
          <button className="cc-btn primary" onClick={activar} disabled={busy}>{busy ? "Activando…" : "Activar recordatorios"}</button>
        </>
      )}
      {state === "activo" && (
        <>
          <p>Activados en este celular.</p>
          <button className="cc-btn" onClick={() => probar()}>Enviar una prueba</button>
        </>
      )}
      {error && <p className="cc-err" style={{ marginTop: 10 }}>{error}</p>}
    </article>
  );
}
