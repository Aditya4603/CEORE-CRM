// Public inbound lead webhook:
//   POST https://<project>.supabase.co/functions/v1/crm-lead-webhook?key=<company key>
// Body: JSON, form-urlencoded or multipart form fields (GET query params also work).
// Used by website forms, IndiaMart / Facebook lead pushes and Zapier ("Webhooks by Zapier").
// Auth is the company's secret key (checked in crm_webhook_create_lead), so this
// function is deployed with verify_jwt = false and only uses the public anon key.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const MAX_BYTES = 64 * 1024;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-webhook-key",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Wrapped payloads (IndiaMart {"CODE":200,"STATUS":"SUCCESS","RESPONSE":{...}})
// use only the inner lead; otherwise nested objects are lifted one level up.
const WRAPPERS = ["response", "data", "lead"];
function flatten(input: Record<string, unknown>) {
  const wrapKey = Object.keys(input).find(
    (k) => WRAPPERS.includes(k.toLowerCase()) && input[k] && typeof input[k] === "object" && !Array.isArray(input[k]),
  );
  if (wrapKey) input = input[wrapKey] as Record<string, unknown>;
  const out: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    if (v == null || v === "" || k in out) return;
    out[k] = Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);
  };
  for (const [k, v] of Object.entries(input)) if (v === null || typeof v !== "object" || Array.isArray(v)) put(k, v);
  for (const v of Object.values(input))
    if (v && typeof v === "object" && !Array.isArray(v))
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) put(k2, v2);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST" && req.method !== "GET") return reply(405, { ok: false, error: "Use POST" });

  const url = new URL(req.url);
  const key = url.searchParams.get("key") || req.headers.get("x-webhook-key") || "";
  if (!key) return reply(401, { ok: false, error: "Missing key" });

  let fields: Record<string, unknown> = {};
  for (const [k, v] of url.searchParams) if (k !== "key") fields[k] = v;
  if (req.method === "POST") {
    const raw = await req.text();
    if (raw.length > MAX_BYTES) return reply(413, { ok: false, error: "Body too large" });
    const type = req.headers.get("content-type") || "";
    try {
      if (type.includes("application/json") || /^\s*[{[]/.test(raw)) {
        const body = raw ? JSON.parse(raw) : {};
        const obj = Array.isArray(body) ? body[0] ?? {} : body;
        fields = { ...fields, ...(obj as Record<string, unknown>) };
      } else if (type.includes("multipart/form-data")) {
        const fd = await new Request(req.url, { method: "POST", headers: req.headers, body: raw }).formData();
        for (const [k, v] of fd) if (typeof v === "string") fields[k] = v;
      } else {
        for (const [k, v] of new URLSearchParams(raw)) fields[k] = v;
      }
    } catch {
      return reply(400, { ok: false, error: "Could not read the body (send JSON or form fields)" });
    }
  }
  const payload = flatten(fields);
  if (!Object.keys(payload).length) return reply(400, { ok: false, error: "No fields sent" });

  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/crm_webhook_create_lead`, {
    method: "POST",
    headers: {
      apikey: Deno.env.get("SUPABASE_ANON_KEY")!,
      Authorization: `Bearer ${Deno.env.get("SUPABASE_ANON_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_token: key, p_payload: payload }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const invalidKey = data?.code === "28000";
    return reply(invalidKey ? 401 : 400, { ok: false, error: invalidKey ? "Invalid or revoked key" : data?.message || "Could not create lead" });
  }
  return reply(200, data);
});
