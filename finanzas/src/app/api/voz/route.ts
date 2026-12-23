import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";

/**
 * Registrar por voz.
 *
 * POST /api/voz  { texto }  con el encabezado Authorization: Bearer <sesión de Supabase>
 *  → la IA lee lo que contaste, mira tus cuentas, negocios, categorías y deudas,
 *    y devuelve una PROPUESTA de movimientos. No guarda nada: tú confirmas en la app.
 *
 * La llave de la IA (ANTHROPIC_API_KEY) vive solo aquí, en el servidor.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const anon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim().replace(/\s+/g, "");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

type Row = Record<string, unknown> & { id: string };

const TIPOS = ["gasto", "ingreso", "transferencia", "pago_deuda", "prestamo_deuda"] as const;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return json({ ok: false, error: "Falta la llave de la IA (ANTHROPIC_API_KEY) en Vercel." }, 500);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ ok: false, error: "Inicia sesión de nuevo." }, 401);

  let texto = "";
  try { texto = String((await req.json())?.texto ?? "").trim(); } catch {}
  if (!texto) return json({ ok: false, error: "No llegó lo que dijiste." }, 400);
  if (texto.length > 8000) texto = texto.slice(0, 8000);

  // Se consulta Supabase como TÚ (con tu sesión): solo ve tus datos
  const db = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: ue } = await db.auth.getUser(token);
  if (ue || !u?.user) return json({ ok: false, error: "Tu sesión venció. Cierra y abre la app." }, 401);

  const [b, a, c, d, bal, dbal] = await Promise.all([
    db.from("businesses").select("id,name,partner_name,partner_share,archived").order("sort"),
    db.from("accounts").select("id,name,type,bank,currency,business_id,archived,parent_id").order("sort"),
    db.from("categories").select("id,name,kind,business_id,archived").order("sort"),
    db.from("debts").select("id,person,direction,description,business_id,currency,total_amount,archived"),
    db.from("account_balances").select("account_id,balance"),
    db.from("debt_balances").select("debt_id,paid"),
  ]);
  const err = b.error || a.error || c.error;
  if (err) return json({ ok: false, error: err.message }, 500);

  const businesses = (b.data as Row[]).filter((x) => !x.archived);
  const accounts = (a.data as Row[]).filter((x) => !x.archived);
  const categories = (c.data as Row[]).filter((x) => !x.archived);
  const debts = ((d.data as Row[]) ?? []).filter((x) => !x.archived);
  const balance = new Map(((bal.data as { account_id: string; balance: number }[]) ?? []).map((r) => [r.account_id, Number(r.balance)]));
  const paid = new Map(((dbal.data as { debt_id: string; paid: number }[]) ?? []).map((r) => [r.debt_id, Number(r.paid)]));

  // Códigos cortos (B1, A1, C1, D1) para que la IA no tenga que copiar identificadores largos
  const code = new Map<string, string>(); // código → id real
  const alias = (prefix: string, rows: Row[]) => rows.map((r, i) => { const k = `${prefix}${i + 1}`; code.set(k, r.id); return k; });
  const bK = alias("B", businesses), aK = alias("A", accounts), cK = alias("C", categories), dK = alias("D", debts);
  const bizCode = new Map(businesses.map((x, i) => [x.id, bK[i]]));
  const bizName = new Map(businesses.map((x) => [x.id, String(x.name)]));
  const TYPE: Record<string, string> = { bank: "banco", pocket: "bolsillo", cash: "efectivo", card: "tarjeta de crédito", other: "otro" };

  const ctx = [
    "NEGOCIOS:",
    ...businesses.map((x, i) => `${bK[i]} · ${x.name}${x.partner_name ? ` (socio ${x.partner_name}, ${x.partner_share}% de la utilidad de cada venta)` : ""}`),
    "",
    "CUENTAS (código · nombre · tipo · negocio · saldo actual):",
    ...accounts.map((x, i) => `${aK[i]} · ${x.name} · ${TYPE[String(x.type)] ?? x.type}${x.parent_id ? " (parte en dólares)" : ""} · ${bizName.get(String(x.business_id)) ?? "?"} · ${Math.round(balance.get(x.id) ?? 0).toLocaleString("es-CO")} ${x.currency}`),
    "",
    "CATEGORÍAS (código · nombre · tipo · negocio):",
    ...categories.map((x, i) => `${cK[i]} · ${x.name} · ${x.kind === "income" ? "ingreso" : "gasto"} · ${bizCode.get(String(x.business_id))} ${bizName.get(String(x.business_id)) ?? ""}`),
    "",
    "DEUDAS ABIERTAS (código · persona · dirección · detalle · falta):",
    ...debts.map((x, i) => {
      const left = Number(x.total_amount) - (paid.get(x.id) ?? 0);
      return `${dK[i]} · ${x.person} · ${x.direction === "owed" ? "ME DEBE a mí" : "YO LE DEBO"} · ${x.description ?? ""} · ${Math.round(left).toLocaleString("es-CO")} ${x.currency}`;
    }),
  ].join("\n");

  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
  const dia = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", weekday: "long" }).format(new Date());

  const system = `Eres el asistente contable de la app JH Finanzas de Julián (Cartagena, Colombia). Él te cuenta en voz, de forma natural y desordenada, lo que ha hecho con su plata. Tu trabajo es convertir eso en movimientos para registrar, usando SOLO los códigos de cuentas, negocios, categorías y deudas que te doy.

Reglas:
- Un movimiento por cada compra, pago, cobro o traslado distinto. Si menciona varias cosas en una sola compra con un solo pago, haz un movimiento por cada cosa solo si dice el valor de cada una; si no, uno solo.
- Montos en pesos colombianos (o en dólares si la cuenta es en USD). Lenguaje colombiano: "lucas"/"barras" = miles (20 lucas = 20.000), "un palo"/"una melena" = 1.000.000, "medio palo" = 500.000, "quinientos" en contexto de compras = 500.000 si es algo grande y 500 solo si es obvio. "2 con 5" = 2.500.000 si se habla de millones. Nunca inventes un monto: si no lo dijo, pon 0 y explícalo en "duda".
- Fecha: hoy es ${dia} ${hoy}. Convierte "ayer", "el lunes", "anoche" a fecha YYYY-MM-DD. Si no dice fecha, usa hoy.
- Cuenta: de dónde salió o a dónde entró la plata. "En efectivo"/"cash" → una cuenta de tipo efectivo (elige la que encaje por negocio o por nombre; si duda, la caja menor o el efectivo general). "Con la tarjeta"/"con la Amex"/"Nubank" → la tarjeta de crédito. "Transferí"/"por Nequi"/"del banco" → la cuenta de banco o bolsillo que encaje. Si no se sabe, elige la más probable y dilo en "duda".
- Negocio y categoría: deduce el negocio por el contexto (carros/oficina → JH Autos; motos → JH Bikes; oro, cadenas, pulseras → Oro; inversiones/dólares/préstamos grandes → Inversiones JH; comida, casa, ropa, salud, diversión → Personal). Usa una categoría de ESE negocio y del tipo correcto (gasto o ingreso). Si ninguna encaja, deja categoria en null y sugiere el nombre en "duda".
- Transferencia = mover plata entre dos cuentas propias (de un bolsillo a otro, sacar del cajero a efectivo, consignar efectivo, pagar la tarjeta de crédito desde el banco). Lleva cuenta (origen) y cuenta_destino; negocio y categoria en null.
- pago_deuda = abono o pago de una deuda que ya existe en la lista (yo le pago a alguien a quien le debo, o alguien me abona lo que me debe). prestamo_deuda = sumar más plata a una deuda existente (le presto más a alguien de la lista, o alguien me presta más). Usa el código de la deuda y la cuenta por donde pasó la plata. Si habla de un préstamo con alguien que NO está en la lista, regístralo como gasto o ingreso según el caso y avisa en "duda" que conviene crear la deuda.
- descripcion: corta y clara, como la escribiría él (ej. "Almuerzo corrientazo", "Gasolina Honda", "Abono de Rubén").
- duda: null si todo es claro; si adivinaste algo (cuenta, negocio, monto, fecha), explícalo en una frase corta.
- No registres cosas que solo menciona como plan o intención ("mañana voy a pagar…"), ni saldos que solo te cuenta. Si algo no se puede registrar, ponlo en "preguntas".
- resumen: 1 o 2 frases en español sencillo de lo que entendiste.

${ctx}`;

  const nullable = (keys: string[]) => (keys.length ? { anyOf: [{ type: "string", enum: keys }, { type: "null" }] } : { type: "null" });
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["movimientos", "resumen", "preguntas"],
    properties: {
      resumen: { type: "string" },
      preguntas: { type: "array", items: { type: "string" } },
      movimientos: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["tipo", "fecha", "monto", "cuenta", "cuenta_destino", "negocio", "categoria", "deuda", "descripcion", "duda"],
          properties: {
            tipo: { type: "string", enum: [...TIPOS] },
            fecha: { type: "string", description: "YYYY-MM-DD" },
            monto: { type: "number" },
            cuenta: { type: "string", enum: aK },
            cuenta_destino: nullable(aK),
            negocio: nullable(bK),
            categoria: nullable(cK),
            deuda: nullable(dK),
            descripcion: { type: "string" },
            duda: { anyOf: [{ type: "string" }, { type: "null" }] },
          },
        },
      },
    },
  };

  const client = new Anthropic();
  let out: { movimientos: Record<string, unknown>[]; resumen: string; preguntas: string[] } | null = null;
  for (let attempt = 0; attempt < 2 && !out; attempt++) {
    try {
      const r = await client.beta.messages.create({
        model: "claude-opus-5-6",
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system,
        messages: [{ role: "user", content: texto }],
      });
      if (r.stop_reason === "refusal") return json({ ok: false, error: "La IA no pudo procesar ese mensaje. Intenta decirlo de otra forma." }, 422);
      if (r.stop_reason === "schema_enforcement_failed") continue; // se intenta otra vez
      if (r.stop_reason !== "end_turn") return json({ ok: false, error: `La IA no terminó (${r.stop_reason}). Intenta con un mensaje más corto.` }, 422);
      const txt = r.content.map((x) => (x.type === "text" ? x.text : "")).join("");
      out = JSON.parse(txt);
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      if (e instanceof Anthropic.AuthenticationError) return json({ ok: false, error: "La llave de la IA no es válida. Revisa ANTHROPIC_API_KEY en Vercel." }, 500);
      if (e instanceof Anthropic.RateLimitError) return json({ ok: false, error: "La IA está ocupada. Intenta en un minuto." }, 429);
      if (e instanceof Anthropic.APIError) return json({ ok: false, error: `Error de la IA: ${e.message}` }, 502);
      return json({ ok: false, error: "No me pude conectar con la IA." }, 502);
    }
  }
  if (!out) return json({ ok: false, error: "La IA no devolvió una respuesta clara. Intenta otra vez." }, 422);

  const real = (k: unknown) => (typeof k === "string" ? code.get(k) ?? null : null);
  const movimientos = out.movimientos.map((m) => ({
    tipo: m.tipo,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(m.fecha)) ? m.fecha : hoy,
    monto: Math.max(0, Number(m.monto) || 0),
    account_id: real(m.cuenta),
    to_account_id: real(m.cuenta_destino),
    business_id: real(m.negocio),
    category_id: real(m.categoria),
    debt_id: real(m.deuda),
    descripcion: String(m.descripcion ?? ""),
    duda: m.duda ? String(m.duda) : null,
  }));
  return json({ ok: true, resumen: out.resumen, preguntas: out.preguntas ?? [], movimientos });
}
