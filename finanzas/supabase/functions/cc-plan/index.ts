// JH Comando · asistente para organizar el día.
// La app le manda lo que Julián dijo (voz o texto) y su día (tareas, citas, rutinas);
// Claude devuelve un plan con horas, un resumen y consejos. La app lo muestra y él decide qué agregar.
// Necesita el secreto ANTHROPIC_API_KEY en Supabase (Edge Functions → Secrets).
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: "Inicia sesión de nuevo." }, 401);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "sin_clave" });

  let body: { text?: string; context?: unknown } = {};
  try { body = await req.json(); } catch {}
  const text = (body.text || "").trim();
  if (!text) return json({ error: "No me dijiste nada." }, 400);

  const client = new Anthropic({ apiKey: key });
  try {
    const r = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `Mi día (JSON):\n${JSON.stringify(body.context)}\n\nLo que dije:\n${text}` }],
    // deno-lint-ignore no-explicit-any
    } as any);
    if (r.stop_reason === "refusal") return json({ error: "La IA no pudo responder a eso. Dilo de otra forma." });
    if (r.stop_reason === "max_tokens") return json({ error: "La respuesta quedó cortada. Intenta con menos cosas a la vez." });
    // deno-lint-ignore no-explicit-any
    const out = (r.content as any[]).filter((b) => b.type === "text").map((b) => b.text).join("");
    const plan = JSON.parse(out);
    return json({ plan });
  } catch (e) {
    const x = e as { status?: number; message?: string };
    if (x.status === 401) return json({ error: "La clave de la IA no sirve. Revísala en Supabase." });
    if (x.status === 429 || x.status === 529) return json({ error: "La IA está ocupada. Intenta en un minuto." });
    return json({ error: "No pude organizar: " + (x.message || String(e)).slice(0, 200) });
  }
});
