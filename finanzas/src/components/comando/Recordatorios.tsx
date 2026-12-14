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

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  try { return await navigator.serviceWorker.register("/comando-sw.js", { scope: "/comando" }); } catch { return null; }
}

export function Recordatorios({ toast }: { toast: (s: string) => void }) {
  const [state, setState] = useState<State>("cargando");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "instalar" : "nosoporta"); return;
      }
      if (Notification.permission === "denied") { setState("bloqueado"); return; }
      const reg = await registerSW();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        // por si cambió: se vuelve a guardar
        await sb().from("cc_push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON() });
        setState("activo");
      } else setState("apagado");
    })();
  }, []);

  const activar = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "bloqueado" : "apagado"); return; }
      const reg = await registerSW();
      if (!reg) throw new Error("No se pudo preparar el celular para recibir avisos.");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
      const { error } = await sb().from("cc_push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON() });
      if (error) throw error;
      setState("activo");
      await probar(true);
    } catch (e) {
      toast(errorText(e));
    } finally { setBusy(false); }
  };

  const probar = async (silent = false) => {
    const { data, error } = await sb().functions.invoke("cc-push", { body: { test: true } });
    if (error || !data?.ok) { if (!silent) toast("No se pudo enviar la prueba. Intenta de nuevo."); return; }
    if (!silent) toast("Prueba enviada");
  };

  return (
    <article className="cc-card">
      <h3>Recordatorios</h3>
      {state === "cargando" && <p className="cc-muted">Revisando…</p>}
      {state === "instalar" && <p>Para recibir avisos, primero agrega JH Comando a la pantalla de inicio (Safari → Compartir → Agregar a pantalla de inicio) y ábrela desde el ícono.</p>}
      {state === "nosoporta" && <p className="cc-muted">Este navegador no recibe notificaciones. En el iPhone, ábrela desde el ícono de la pantalla de inicio.</p>}
      {state === "bloqueado" && <p>Las notificaciones están bloqueadas. Actívalas en Ajustes → Notificaciones → JH Comando.</p>}
      {state === "apagado" && (
        <>
          <p>Te aviso en el celular lo importante: el día que vence a las 8:00 a. m., a la hora que elijas en cada tarea y un resumen cada mañana a las 7:00.</p>
          <button className="cc-btn primary" onClick={activar} disabled={busy}>{busy ? "Activando…" : "Activar recordatorios"}</button>
        </>
      )}
      {state === "activo" && (
        <>
          <p>Activados en este celular. Lo marcado como Importante con fecha te llega ese día a las 8:00 a. m., y cada mañana a las 7:00 un resumen.</p>
          <button className="cc-btn" onClick={() => probar()}>Enviar una prueba</button>
        </>
      )}
    </article>
  );
}
