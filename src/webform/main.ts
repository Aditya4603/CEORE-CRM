// Public web form page (form.html?id=<form id>). Plain TypeScript, no React, so
// it loads fast inside other websites. Opened directly or in an iframe.
// form.html?preview=1 is the live preview in Settings → Web forms.
import "./webform.css";

type Field = {
  api_name: string;
  label: string;
  type: string;
  required: boolean;
  options: { label: string; value: string }[];
};
export type FormSettings = {
  title?: string;
  description?: string;
  button?: string;
  color?: string;
  success?: string;
  redirect?: string;
};
type Definition = { ok: boolean; settings: FormSettings; fields: Field[] };

const root = document.getElementById("form")!;
const query = new URLSearchParams(location.search);
const formId = query.get("id") ?? "";
const isPreview = query.has("preview");
const embedded = window.parent !== window;

// Campaign details for the lead: from this page's own link, or (embedded) sent
// by the website's embed code, because a frame cannot read the website's address.
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const utm: Record<string, string> = {};
const addUtm = (get: (k: string) => unknown) =>
  UTM.forEach((k) => { const v = get(k); if (typeof v === "string" && v) utm[k] = v; });
addUtm((k) => query.get(k));
window.addEventListener("message", (e) => {
  if (embedded && e.source === window.parent && e.data?.ceoreUtm) addUtm((k) => e.data.ceoreUtm[k]);
});

async function rpc(name: string, args: unknown) {
  const key = import.meta.env.VITE_SUPABASE_KEY as string;
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

// All text goes in with textContent, never as HTML.
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | null)[]) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...kids.filter((k): k is Node => !!k));
  return node;
}

const showMessage = (title: string, text = "") =>
  root.replaceChildren(el("div", { className: "done" }, el("h1", { textContent: title }), text ? el("p", { textContent: text }) : null));

const INPUT_TYPE: Record<string, string> = {
  email: "email", phone: "tel", date: "date", datetime: "datetime-local",
  number: "number", decimal: "number", currency: "number", percent: "number",
};
const AUTOCOMPLETE: Record<string, string> = {
  first_name: "given-name", last_name: "family-name", email: "email", phone: "tel", mobile: "tel",
  company_name: "organization", street: "street-address", city: "address-level2", state: "address-level1",
  zip_code: "postal-code", country: "country-name",
};

function fieldRow(f: Field) {
  const id = `f_${f.api_name}`;
  const label = el("label", { htmlFor: id }, document.createTextNode(f.label), f.required ? el("span", { className: "req", textContent: " *" }) : null);
  const error = el("div", { className: "error", id: `e_${f.api_name}` });
  let input: HTMLElement;
  if (f.type === "checkbox") {
    const box = el("input", { type: "checkbox", id, name: f.api_name });
    return el("div", { className: "row check" }, box, label, error);
  }
  if (f.type === "multiselect") {
    input = el("div", { className: "choices" }, ...f.options.map((o) =>
      el("label", {}, el("input", { type: "checkbox", name: f.api_name, value: o.value }), document.createTextNode(o.label))));
  } else if (f.type === "picklist") {
    input = el("select", { id, name: f.api_name }, el("option", { value: "", textContent: "Select…" }),
      ...f.options.map((o) => el("option", { value: o.value, textContent: o.label })));
  } else if (f.type === "textarea") {
    input = el("textarea", { id, name: f.api_name, rows: 4, maxLength: 5000 });
  } else {
    const box = el("input", { id, name: f.api_name, type: INPUT_TYPE[f.type] ?? "text", maxLength: 300 });
    if (box.type === "number") box.step = f.type === "number" ? "1" : "any";
    box.autocomplete = (AUTOCOMPLETE[f.api_name] ?? "on") as AutoFill;
    input = box;
  }
  return el("div", { className: "row" }, label, input, error);
}

function readValues(form: HTMLFormElement, fields: Field[]) {
  const data = new FormData(form);
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "checkbox") out[f.api_name] = data.has(f.api_name);
    else if (f.type === "multiselect") out[f.api_name] = data.getAll(f.api_name);
    else {
      const v = String(data.get(f.api_name) ?? "").trim();
      out[f.api_name] = v && f.type === "datetime" ? new Date(v).toISOString() : v;
    }
  }
  return out;
}

function render(def: Definition) {
  const s = def.settings;
  document.title = s.title || "Form";
  document.documentElement.style.setProperty("--color", /^#[0-9a-f]{6}$/i.test(s.color ?? "") ? s.color! : "#3758f9");

  const trap = el("input", { type: "text", name: "_website_url", tabIndex: -1, autocomplete: "off" });
  const button = el("button", { type: "submit", textContent: s.button || "Submit" });
  const formError = el("div", { className: "error" });
  formError.setAttribute("role", "alert");
  const form = el("form", { noValidate: true },
    s.title ? el("h1", { textContent: s.title }) : null,
    s.description ? el("p", { className: "desc", textContent: s.description }) : null,
    ...def.fields.map(fieldRow),
    // Hidden from people; bots fill it in and are ignored.
    el("div", { className: "trap", ariaHidden: "true" }, el("label", { textContent: "Leave this empty" }, trap)),
    formError,
    button);

  const showError = (field: string | undefined, text: string) => {
    const target = field ? document.getElementById(`e_${field}`) : null;
    (target ?? formError).textContent = text;
    if (target) (form.querySelector(`[name="${CSS.escape(field!)}"]`) as HTMLElement | null)?.focus();
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.querySelectorAll(".error").forEach((n) => (n.textContent = ""));
    const values = readValues(form, def.fields);
    const missing = def.fields.filter((f) => f.required && (!values[f.api_name] || (values[f.api_name] as unknown[]).length === 0));
    missing.reverse().forEach((f) => showError(f.api_name, `${f.label} is required.`));
    if (missing.length || isPreview) return;
    button.disabled = true;
    button.textContent = "Sending…";
    try {
      const res = await rpc("crm_web_form_submit", { p_id: formId, p_values: values, p_trap: trap.value, p_utm: utm });
      if (!res.ok) return showError(res.field, res.error);
      showMessage(s.success || "Thank you! We will contact you soon.");
      if (/^https?:\/\//i.test(s.redirect ?? "")) {
        // In a website the embed code moves the whole page; here it would only move the frame.
        if (embedded) window.parent.postMessage({ ceoreForm: formId, redirect: s.redirect }, "*");
        else location.href = s.redirect!;
      }
    } catch {
      showError(undefined, "Could not send. Check your internet connection and try again.");
    } finally {
      button.disabled = false;
      button.textContent = s.button || "Submit";
    }
  });
  root.replaceChildren(form);
}

// Tell the website how tall the form is, so there is no inner scrollbar.
if (embedded && !isPreview) {
  new ResizeObserver(() =>
    window.parent.postMessage({ ceoreForm: formId, height: Math.ceil(root.getBoundingClientRect().height) }, "*"),
  ).observe(root);
}

if (isPreview) {
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data?.ceorePreview) render(e.data.ceorePreview);
  });
  window.parent.postMessage({ ceorePreviewReady: true }, location.origin);
} else {
  root.replaceChildren(el("p", { className: "desc", textContent: "Loading…" }));
  const load = () => rpc("crm_web_form_get", { p_id: formId });
  load().catch(load) // one retry: the server can be slow to wake up
    .then((def: Definition) => (def.ok && def.fields.length ? render(def) : showMessage("This form is not available")))
    .catch(() => showMessage("This form could not be loaded", "Please refresh the page to try again."));
}
