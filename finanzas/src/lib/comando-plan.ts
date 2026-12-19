// JH Comando · asistente para organizar el día (voz o texto).
// Con IA: la función cc-plan de Supabase. Sin IA (o si falla): este planificador local.
import { addDays, dayPlan, hhmm, mins, parseQuick, today, type Model, type Task } from "./comando";

export interface PlanItem { title: string; area: string; day: string; start: string | null; end: string | null; existing_id: string | null; note: string }
export interface Plan { resumen: string; consejos: string[]; items: PlanItem[]; local?: boolean }

// ---------------- Negocio según las palabras ----------------
const AREA_WORDS: [string, RegExp][] = [
  ["bikes", /\b(moto|motos|nmax|dr ?150|adr|pulsar|scooter)\b/i],
  ["jh", /\b(oro|ray-?ban|gafas|joya|joyas|dije|cadena|anillo|rolex|negociando)\b/i],
  ["marca", /\b(0 ?a ?100|video|videos|grabar|contenido|reel|reels|historias|dragy|redes|instagram|tiktok|youtube)\b/i],
  ["casa", /\b(casa|aseo|hogar|arriendo|mercado|nevera|lavadora)\b/i],
  ["personal", /\b(alejandra|novia|mam[aá]|pap[aá]|familia|regalo|prima|primo|gimnasio|gym|m[eé]dico|dentista|cumplea[nñ]os|almuerzo con)\b/i],
  ["autos", /\b(carro|carros|camioneta|traspaso|cliente|clientes|oficina|felo|peritaje|runt|soat|tecnomec[aá]nica|mazda|cx-?\d+|sandero|tracker|honda|cr-?v|audi|logan|nissan|march|toyota|kia|chevrolet|renault|jetta|volkswagen|ford|hyundai|bmw|mercedes|jh autos)\b/i],
];
export function guessArea(m: Model, text: string, fallback: string) {
  for (const [id, re] of AREA_WORDS) if (m.areaById[id] && re.test(text)) return id;
  return fallback;
}

// ---------------- ¿Ya existe? ----------------
const STOP = new Set("a al de del la las el los un una y o en con para por que mi mis su sus lo le se hoy mañana hacer debo tengo".split(" "));
const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
export function findExisting(m: Model, title: string): Task | null {
  const a = new Set(words(title));
  if (!a.size) return null;
  let best: Task | null = null, score = 0;
  for (const t of m.tasks) {
    if (t.status === "hecha") continue;
    const b = [...new Set(words(t.title))];
    const common = b.filter((w) => a.has(w)).length;
    const s = common / a.size;
    if (common >= 2 && s >= 0.6 && s > score) { best = t; score = s; }
  }
  return best;
}

// ---------------- Duración realista ----------------
function durOf(title: string) {
  if (/\b(llam|escrib|mensaj|whatsapp|respond|confirm|envi|mand|pag|cobr)/i.test(title)) return 30;
  if (/\b(grab|video|contenido|edit|traspaso|tr[aá]nsito|peritaje|taller|revis|aeropuerto|recog|llev)/i.test(title)) return 90;
  return 60;
}

const LEAD = /^(hoy|mañana|también|tambien|luego|despu[eé]s|primero|y|entonces|bueno|creo que)?\s*(debo|tengo que|necesito|quiero|me toca|hay que|puedo|voy a|toca)?\s*/i;

/** Parte lo que dijo en cosas sueltas: "llamar a X, escribir a Y y grabar el video" */
export function splitThings(text: string): string[] {
  return text
    .split(/[\n.;]+|,\s*|\s+(?:y|luego|despu[eé]s)\s+(?=(?:debo\s+|tengo que\s+)?[a-záéíóúñ]+(?:ar|er|ir)(?:le|les|lo|la|los|las|me|te|se)?\b)/i)
    .map((s) => s.trim().replace(LEAD, "").trim())
    .filter((s) => s.length > 2 && !/^(eso es todo|nada m[aá]s|listo|gracias)$/i.test(s));
}

/** Plan sin IA: entiende fechas y horas, mira si ya existe, y ubica lo demás en huecos libres */
export function planLocal(m: Model, text: string, t = today(), now = new Date()): Plan {
  const general = parseQuick(text, t); // "Hoy debo…" / "Mañana tengo…" vale para todo
  const dayAll = /\b(ma[nñ]ana|hoy|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i.test(text.slice(0, 40)) ? general.due : null;
  const firstArea = m.areas.find((a) => a.kind === "trabajo")?.id ?? m.areas[0]?.id ?? "";
  const raw = splitThings(text).map((s) => {
    const p = parseQuick(s, t);
    const ex = findExisting(m, p.title);
    const area = ex?.area ?? guessArea(m, s, firstArea);
    return { title: ex ? ex.title : p.title.charAt(0).toUpperCase() + p.title.slice(1), area, day: p.due ?? dayAll ?? ex?.due ?? t, start: p.time, end: p.end, existing_id: ex?.id ?? null, note: "" } as PlanItem;
  });

  // Huecos libres por día
  const busy: Record<string, [number, number][]> = {};
  const occ = (day: string) => {
    if (!busy[day]) busy[day] = dayPlan(m, day, () => true).eventos.filter((x) => x.status !== "hecha" && !raw.some((r) => r.existing_id === x.id))
      .map((x) => { const s = mins(x.due_time!); return [s, x.end_time ? mins(x.end_time) : s + 60] as [number, number]; });
    return busy[day];
  };
  for (const it of raw) if (it.start) { const s = mins(it.start); const e = it.end ? mins(it.end) : s + durOf(it.title); it.end = it.end ?? hhmm(e); occ(it.day).push([s, e]); }
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const kind = (a: string) => m.areaById[a]?.kind ?? "trabajo";
  const sueltas = raw.filter((x) => !x.start).sort((a, b) => (kind(a.area) === kind(b.area) ? 0 : kind(a.area) === "trabajo" ? -1 : 1));
  for (const it of sueltas) {
    const d = durOf(it.title);
    let c = Math.max(8 * 60, it.day === t ? Math.ceil((nowMin + 10) / 15) * 15 : 8 * 60);
    if (kind(it.area) === "personal") c = Math.max(c, 18 * 60);
    const list = occ(it.day).sort((a, b) => a[0] - b[0]);
    for (const [s, e] of list) { if (c + d <= s) break; if (e > c) c = Math.ceil(e / 15) * 15; }
    if (c + d <= 22 * 60) { it.start = hhmm(c); it.end = hhmm(c + d); it.note = "Hueco libre"; list.push([c, c + d]); }
  }

  const items = raw.sort((a, b) => (a.day + (a.start ?? "99")).localeCompare(b.day + (b.start ?? "99")));
  const conHora = items.filter((x) => x.start);
  const consejos: string[] = [];
  const calle = items.filter((x) => /\b(recoger|llevar|ir|ver|mostrar|tr[aá]nsito|taller|peritaje|banco|notar[ií]a|aeropuerto)\b/i.test(x.title));
  if (calle.length >= 2) consejos.push(`Tienes ${calle.length} salidas a la calle: júntalas en una sola vuelta para no perder tiempo en tráfico.`);
  const msgs = items.filter((x) => /\b(llamar|escribir|mensaje|responder|confirmar)\b/i.test(x.title));
  if (msgs.length >= 2) consejos.push(`Haz las ${msgs.length} llamadas y mensajes seguidos, en un solo bloque de media hora.`);
  if (items.some((x) => x.existing_id)) consejos.push("Lo que ya estaba en tu lista no se repite: solo le pongo la hora.");
  const atras = dayPlan(m, t, () => true).atrasado.length;
  if (atras) consejos.push(`Tienes ${atras} cosas atrasadas. Escoge una sola para cerrarla hoy.`);
  if (!consejos.length) consejos.push("Empieza por lo que más plata mueve y deja lo personal para después del trabajo.");
  const first = conHora[0], last = conHora[conHora.length - 1];
  const resumen = items.length
    ? `Anoté ${items.length} ${items.length === 1 ? "cosa" : "cosas"}${first ? `. Arrancas a las ${hourLabelShort(first.start!)} con “${first.title}”` : ""}${last && last !== first ? ` y terminas hacia las ${hourLabelShort(last.end ?? last.start!)}` : ""}. Revisa las horas y toca Agregar.`.replace("m.. ", "m. ")
    : "No entendí tareas en lo que dijiste. Dilo como una lista: “llamar a Mauricio a las 3, grabar el video y pasar por el taller”.";
  return { resumen, consejos: consejos.slice(0, 4), items, local: true };
}
const hourLabelShort = (h: string) => { const n = mins(h); const hh = Math.floor(n / 60); return `${hh % 12 || 12}:${String(n % 60).padStart(2, "0")} ${hh < 12 ? "a. m." : "p. m."}`; };

/** Lo que se le manda a la IA: áreas, tareas abiertas y citas de la semana (sin datos de más) */
export function planContext(m: Model, t = today(), now = new Date(), prev?: Plan | null) {
  const lim = addDays(t, 7);
  return {
    hoy: t,
    dia_semana: new Date(t + "T12:00:00").toLocaleDateString("es-CO", { weekday: "long" }),
    hora_actual: hhmm(now.getHours() * 60 + now.getMinutes()),
    areas: m.areas.map((a) => ({ id: a.id, nombre: a.name, tipo: a.kind })),
    tareas_abiertas: m.tasks.filter((x) => x.status !== "hecha").slice(0, 200).map((x) => ({ id: x.id, titulo: x.title, area: x.area, fecha: x.due, hora: x.due_time?.slice(0, 5) ?? null, hasta: x.end_time?.slice(0, 5) ?? null })),
    eventos: m.tasks.filter((x) => x.status !== "hecha" && x.due && x.due >= t && x.due <= lim && x.due_time).map((x) => ({ id: x.id, titulo: x.title, fecha: x.due, de: x.due_time!.slice(0, 5), hasta: x.end_time?.slice(0, 5) ?? null })),
    rutinas_hoy: dayPlan(m, t, () => true).sinHora.filter((i) => i.kind === "rut").map((i) => (i.kind === "rut" ? i.routine.title : "")),
    ...(prev ? { plan_anterior: prev.items } : {}),
  };
}

/** Limpia lo que devuelve la IA para que no meta nada raro */
export function cleanPlan(m: Model, p: Plan, t = today()): Plan {
  const hm = (s: string | null) => (s && /^\d{1,2}:\d{2}$/.test(s) ? s.padStart(5, "0") : null);
  const fallback = m.areas[0]?.id ?? "";
  return {
    resumen: String(p.resumen || ""),
    consejos: (p.consejos || []).map(String).slice(0, 5),
    items: (p.items || []).map((x) => ({
      title: String(x.title || "").slice(0, 200),
      area: m.areaById[x.area] ? x.area : guessArea(m, x.title || "", fallback),
      day: /^\d{4}-\d{2}-\d{2}$/.test(x.day) ? x.day : t,
      start: hm(x.start), end: hm(x.end),
      existing_id: x.existing_id && m.tasks.some((k) => k.id === x.existing_id) ? x.existing_id : null,
      note: String(x.note || ""),
    })).filter((x) => x.title),
  };
}
