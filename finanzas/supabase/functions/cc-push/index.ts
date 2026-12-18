// JH Comando · envía las notificaciones al iPhone.
// Lo llama la base de datos cada 5 minutos (pg_cron) y cada mañana para el resumen.
// También lo llama la app (con la sesión del usuario) para enviar una notificación de prueba.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
webpush.setVapidDetails("mailto:avisos@jh-comando.app", Deno.env.get("CC_VAPID_PUBLIC")!, Deno.env.get("CC_VAPID_PRIVATE")!);

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cc-secret" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

let lastErrors: unknown[] = [];
async function sendTo(userId: string | null, payload: Record<string, unknown>) {
  let q = db.from("cc_push_subs").select("endpoint,sub,user_id");
  if (userId) q = q.eq("user_id", userId);
  const { data: subs, error: qe } = await q;
  if (qe) lastErrors.push({ db: qe.message });
  let ok = 0;
  for (const s of subs ?? []) {
    try { await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 3600 }); ok++; }
    catch (e) {
      const x = e as { statusCode?: number; body?: string; message?: string };
      lastErrors.push({ endpoint: s.endpoint.slice(0, 40), code: x.statusCode, body: x.body, msg: x.message });
      if (x.statusCode === 404 || x.statusCode === 410) await db.from("cc_push_subs").delete().eq("endpoint", s.endpoint);
    }
  }
  return ok;
}

const bogotaToday = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch {}
  lastErrors = [];

  // Prueba desde la app: solo con la sesión del usuario
  if (body.test) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data } = await db.auth.getUser(token);
    if (!data.user) return json({ ok: false, error: "Sin sesión" }, 401);
    const n = await sendTo(data.user.id, { title: "JH Comando", body: "Listo: los recordatorios llegan a este celular.", url: "/comando", tag: "prueba" });
    return json({ ok: n > 0, sent: n, errors: lastErrors });
  }

  if (req.headers.get("x-cc-secret") !== Deno.env.get("CC_CRON_SECRET")) return json({ ok: false }, 401);

  if (body.debug) {
    const n = await sendTo(null, { title: "JH Comando", body: "Prueba de recordatorios.", url: "/comando", tag: "prueba" });
    return json({ ok: n > 0, sent: n, errors: lastErrors });
  }

  if (body.resumen) {
    const t = bogotaToday();
    const { data } = await db.from("cc_tasks").select("due,important").neq("status", "hecha").lte("due", t);
    const hoy = (data ?? []).filter((x) => x.due === t).length;
    const venc = (data ?? []).filter((x) => x.due < t).length;
    const { data: rut } = await db.rpc("cc_routines_on", { d: t });
    const pagos = (rut ?? []).filter((r: { title: string }) => /^pagar/i.test(r.title)).map((r: { title: string }) => r.title.replace(/^pagar\s+/i, ""));
    if (!hoy && !venc && !pagos.length) return json({ ok: true, sent: 0 });
    const parts = [hoy ? `${hoy} ${hoy === 1 ? "cosa vence" : "cosas vencen"} hoy` : "", venc ? `${venc} ${venc === 1 ? "vencida" : "vencidas"}` : ""].filter(Boolean);
    let body = parts.length ? parts.join(" y ") + "." : "";
    if (pagos.length) body += (body ? " " : "") + "Pagos de hoy: " + pagos.join(", ") + ".";
    const n = await sendTo(null, { title: "Buenos días, Julián", body, url: "/comando", tag: "resumen" });
    return json({ ok: true, sent: n });
  }

  // Recordatorios que ya tocan
  const { data: due } = await db.from("cc_tasks").select("id,title,area,important,user_id")
    .neq("status", "hecha").lte("remind_at", new Date().toISOString()).is("reminded_at", null).limit(20);
  let sent = 0;
  for (const t of due ?? []) {
    sent += await sendTo(t.user_id, { title: t.important ? "Importante" : "Recordatorio", body: t.title, url: "/comando", tag: t.id });
    await db.from("cc_tasks").update({ reminded_at: new Date().toISOString() }).eq("id", t.id);
  }
  return json({ ok: true, tasks: due?.length ?? 0, sent });
});
