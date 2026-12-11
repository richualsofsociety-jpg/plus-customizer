// Supabase Edge Function: emails the studio (and a confirmation to the customer)
// whenever a new row is inserted into public.quotes.
//
// Triggered by a Database Webhook (Supabase → Database → Webhooks) on INSERT into quotes,
// with an HTTP header  x-webhook-secret: <same value as the WEBHOOK_SECRET secret>.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   API key from resend.com
//   NOTIFY_EMAIL     where new-quote alerts go (your inbox)
//   FROM_EMAIL       e.g. "PLUS Studio <quotes@yourdomain.com>" (domain must be verified in Resend)
//   WEBHOOK_SECRET   any long random string; also set as the webhook header
//   SITE_URL         e.g. https://your-site.netlify.app (used for the admin link)

const env = (k: string) => Deno.env.get(k) ?? "";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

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
  if (!payload || payload.type !== "INSERT" || payload.table !== "quotes") return new Response("ignored");

  const q = payload.record;
  const ref = "PLUS-" + String(q.id).slice(0, 8).toUpperCase();
  const rows = Object.entries(q.summary ?? {})
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6B6A65">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`)
    .join("");
  const table = `<table style="font:14px sans-serif;border-collapse:collapse">${rows}</table>`;

  const studioHtml = `<div style="font:14px sans-serif">
    <h2 style="margin:0 0 8px">New quote request ${esc(ref)}</h2>
    <p><b>${esc(q.contact_name)}</b> · <a href="mailto:${esc(q.contact_email)}">${esc(q.contact_email)}</a>${q.contact_phone ? " · " + esc(q.contact_phone) : ""}</p>
    ${q.notes ? `<p style="white-space:pre-wrap;background:#F5F4F2;padding:10px">${esc(q.notes)}</p>` : ""}
    ${table}
    ${env("SITE_URL") ? `<p><a href="${esc(env("SITE_URL"))}/admin.html">Open in admin →</a> (artwork downloads are there)</p>` : ""}
  </div>`;

  const customerHtml = `<div style="font:14px sans-serif">
    <h2 style="margin:0 0 8px">We got your design, ${esc(String(q.contact_name).split(" ")[0])}!</h2>
    <p>Your reference is <b>${esc(ref)}</b>. The P.L.U.S. team will review it and email you a full quote within 24 hours — no payment yet.</p>
    ${table}
    <p style="color:#6B6A65">Reply to this email if you want to change anything.</p>
  </div>`;

  const errors: string[] = [];
  try { await sendEmail(env("NOTIFY_EMAIL"), `New quote request ${ref} — ${q.contact_name}`, studioHtml, q.contact_email); }
  catch (e) { errors.push(String(e)); }
  try { await sendEmail(q.contact_email, `We received your design (${ref})`, customerHtml, env("NOTIFY_EMAIL")); }
  catch (e) { errors.push(String(e)); }

  if (errors.length) { console.error(errors); return new Response(errors.join("\n"), { status: 500 }); }
  return new Response("sent");
});
