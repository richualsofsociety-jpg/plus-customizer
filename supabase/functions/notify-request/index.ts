// Supabase Edge Function: emails the studio (and a confirmation to the
// customer) whenever someone sends a production request.
//
// Triggered by a Database Webhook (Supabase → Database → Webhooks) on INSERT
// into production_requests, with an HTTP header
//   x-webhook-secret: <same value as the WEBHOOK_SECRET secret>
// Deploy with "Verify JWT" OFF (the webhook secret protects it instead).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   API key from resend.com
//   NOTIFY_EMAIL     where new-request alerts go (your inbox)
//   FROM_EMAIL       e.g. "P.L.U.S. Studio <studio@yourdomain.com>" (domain verified in Resend)
//   WEBHOOK_SECRET   any long random string; also set as the webhook header
//   SITE_URL         optional, e.g. https://your-site.netlify.app (for the admin link)

const env = (k: string) => Deno.env.get(k) ?? "";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));

async function sendEmail(to: string, subject: string, html: string, replyTo?: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("FROM_EMAIL"), to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

Deno.serve(async (req) => {
  if (!env("WEBHOOK_SECRET") || req.headers.get("x-webhook-secret") !== env("WEBHOOK_SECRET")) {
    return new Response("unauthorized", { status: 401 });
  }
  const payload = await req.json().catch(() => null);
  if (!payload || payload.type !== "INSERT" || payload.table !== "production_requests") return new Response("ignored");

  const r = payload.record;
  const s = r.spec ?? {};
  const ref = "REQ-" + String(r.id).replace(/-/g, "").slice(0, 6).toUpperCase();
  const sizes = Object.entries(s.sizes ?? {}).map(([k, v]) => `${k} ${v}`).join(" / ");
  const rows: [string, unknown][] = [
    ["Service", r.service], ["Project", r.project_name], ["Brand", r.brand], ["Garment", r.garment],
    ["Blank", [s.blank_source, s.blank_style].filter(Boolean).join(" — ")],
    ["Fabric", [s.fabric, s.weight].filter(Boolean).join(" · ")], ["Colors", list(s.colors)], ["Fit", s.fit],
    ["Units", r.total_qty ? `${r.total_qty}${sizes ? ` (${sizes})` : ""}` : ""], ["Samples", s.samples],
    ["Decoration", list(s.methods)], ["Placement", list(s.placements)], ["Finishing", list(s.finishing)],
    ["Need by", r.deadline ? `${r.deadline}${s.flexible_date ? " (flexible)" : ""}` : ""],
    ["Budget", r.budget], ["Target / piece", s.unit_target], ["Ship to", s.ship_to],
    ["Files", Array.isArray(r.files) && r.files.length ? `${r.files.length} attached` : ""],
  ];
  const table = `<table style="font:14px sans-serif;border-collapse:collapse">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#7D7B77">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`)
    .join("")}</table>`;

  const studioHtml = `<div style="font:14px sans-serif;color:#111">
    <h2 style="margin:0 0 8px">New production request ${esc(ref)}</h2>
    <p><b>${esc(r.contact_name)}</b> · <a href="mailto:${esc(r.contact_email)}">${esc(r.contact_email)}</a>${r.contact_phone ? " · " + esc(r.contact_phone) : ""}${s.instagram ? " · " + esc(s.instagram) : ""}${s.contact_pref ? ` · prefers ${esc(s.contact_pref)}` : ""}</p>
    ${s.about ? `<p style="white-space:pre-wrap;background:#F4F2EE;padding:10px">${esc(s.about)}</p>` : ""}
    ${table}
    ${s.notes ? `<p style="white-space:pre-wrap;background:#F4F2EE;padding:10px">${esc(s.notes)}</p>` : ""}
    ${env("SITE_URL") ? `<p><a href="${esc(env("SITE_URL"))}">Open the site → ADMIN → REQUESTS</a> for files and the sourcing sheet.</p>` : ""}
  </div>`;

  const customerHtml = `<div style="font:14px sans-serif;color:#111">
    <h2 style="margin:0 0 8px">We got your request, ${esc(String(r.contact_name).split(" ")[0])}.</h2>
    <p>Your reference is <b>${esc(ref)}</b>. We're reviewing your spec and sourcing blanks, fabric and trims now. You'll get a full quote within 24 hours. No payment yet.</p>
    ${table}
    <p style="color:#7D7B77">Reply to this email to add anything or ask a question.</p>
  </div>`;

  const errors: string[] = [];
  try { await sendEmail(env("NOTIFY_EMAIL"), `New request ${ref} — ${r.brand || r.contact_name}: ${r.garment ?? ""}${r.total_qty ? " × " + r.total_qty : ""}`, studioHtml, r.contact_email); }
  catch (e) { errors.push(String(e)); }
  try { await sendEmail(r.contact_email, `We received your request (${ref})`, customerHtml, env("NOTIFY_EMAIL")); }
  catch (e) { errors.push(String(e)); }

  if (errors.length) { console.error(errors); return new Response(errors.join("\n"), { status: 500 }); }
  return new Response("sent");
});
