import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";

/**
 * JH Comando · asistente para organizar el día.
 * POST /api/plan { text, context } con Authorization: Bearer <sesión de Supabase>
 *  → Claude devuelve un plan con horas, un resumen y consejos. No guarda nada: Julián confirma en la app.
 * Usa la misma llave de la IA que JH Finanzas (ANTHROPIC_API_KEY en Vercel).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const anon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim().replace(/\s+/g, "");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

const nul = (t: Record<string, unknown>) => ({ anyOf: [t, { type: "null" }] });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["resumen", "consejos", "items"],
  properties: {
    resumen: { type: "string", description: "2 a 4 frases, en español de Colombia, tuteando: cómo queda el día y por qué ese orden." },
    consejos: { type: "array", items: { type: "string" }, description: "2 a 4 consejos cortos y concretos para este día." },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "area", "day", "start", "end", "existing_id", "note"],
        properties: {
          title: { type: "string", description: "Título corto, como lo diría Julián." },
          area: { type: "string", description: "id del área (de la lista de áreas)." },
          day: { type: "string", description: "YYYY-MM-DD" },
          start: nul({ type: "string", description: "HH:MM de 24 horas" }),
          end: nul({ type: "string", description: "HH:MM de 24 horas" }),
          existing_id: nul({ type: "string", description: "id de la tarea que ya existe, si es la misma cosa. Así se actualiza en vez de repetirla." }),
          note: { type: "string", description: "Por qué a esa hora o cómo hacerlo, una frase. Puede ir vacío." },
        },
      },
    },
  },
};

const SYSTEM = `Eres el asistente de organización de Julián, que vive en Cartagena (Colombia) y tiene varios negocios: JH Autos (compra y venta de carros, su trabajo principal), JH Bikes (motos), Negociando con JH (oro, Ray-Ban, compraventa), Marca personal (videos "0 a 100", redes), y lo personal y la casa.
Él te dice, hablando, lo que tiene que hacer y a veces cómo cree que se puede organizar. Tú le armas el día con horas.
Reglas:
- Respeta las horas que él dijo y las citas que ya tiene (vienen en "eventos"). No pongas dos cosas a la misma hora salvo que sean cortas y se puedan juntar.
- Si algo ya existe en sus tareas abiertas, usa su existing_id en vez de crear otra igual.
- Lo que no tiene hora, ubícalo en huecos libres con una duración realista (llamadas y mensajes 15 a 30 min, vueltas en la calle 1 a 2 h, contenido 1 a 2 h). Agrupa las salidas a la calle y deja los mensajes para bloques cortos.
- Trabajo primero, en horario laboral; lo personal después del trabajo, salvo que él diga otra cosa.
- No pongas nada antes de la hora actual si el día es hoy.
- Si dice "mañana" o un día de la semana, usa esa fecha.
- Incluye en items solo lo que él mencionó (nuevo o existente). No inventes tareas.
- Habla claro y corto, en español de Colombia, tuteando. Nada de relleno.`;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: "sin_clave" });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Inicia sesión de nuevo." }, 401);
  const db = createClient(url, anon, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: "Tu sesión venció. Cierra y abre la app." }, 401);

  let body: { text?: string; context?: unknown } = {};
  try { body = await req.json(); } catch {}
  const text = String(body.text ?? "").trim().slice(0, 6000);
  if (!text) return json({ error: "No me dijiste nada." }, 400);

  const client = new Anthropic();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await client.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: SYSTEM,
        messages: [{ role: "user", content: `Mi día (JSON):\n${JSON.stringify(body.context)}\n\nLo que dije:\n${text}` }],
      });
      if (r.stop_reason === "refusal") return json({ error: "La IA no pudo responder a eso. Dilo de otra forma." });
      if (r.stop_reason === "max_tokens") return json({ error: "La respuesta quedó cortada. Intenta con menos cosas a la vez." });
      if (r.stop_reason !== "end_turn") continue;
      const out = r.content.map((x) => (x.type === "text" ? x.text : "")).join("");
      return json({ plan: JSON.parse(out) });
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      if (e instanceof Anthropic.AuthenticationError) return json({ error: "La llave de la IA no es válida. Revisa ANTHROPIC_API_KEY en Vercel." });
      if (e instanceof Anthropic.RateLimitError) return json({ error: "La IA está ocupada. Intenta en un minuto." });
      if (e instanceof Anthropic.APIError) return json({ error: `Error de la IA: ${e.message}` });
      return json({ error: "No me pude conectar con la IA." });
    }
  }
  return json({ error: "La IA no devolvió una respuesta clara." });
}
