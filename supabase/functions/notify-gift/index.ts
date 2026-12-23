// Supabase Edge Function: emails someone when they've been sent P.L.U.S.
// Tokens, with their claim link.
//
// Triggered by a Database Webhook (Supabase → Database → Webhooks) on INSERT
// and UPDATE of token_gifts, with an HTTP header
//   x-webhook-secret: <same value as the WEBHOOK_SECRET secret>
// It only sends when a gift has just become "sent" (paid for, or sent from a
// balance). Deploy with "Verify JWT" OFF.
//
// Secrets: RESEND_API_KEY, FROM_EMAIL, WEBHOOK_SECRET, SITE_URL (needed for the link).

const env = (k: string) => Deno.env.get(k) ?? "";
const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const THEMES: Record<string, { bg: string; fg: string; sub: string }> = {
  cement: { bg: "#C4C1BA", fg: "#111111", sub: "#3A3936" },
  black: { bg: "#111111", fg: "#F4F2EE", sub: "#9A978F" },
  paper: { bg: "#F4F2EE", fg: "#111111", sub: "#7D7B77" },
  blueprint: { bg: "#1E3A5F", fg: "#F4F2EE", sub: "#A9BCD6" },
};

Deno.serve(async (req) => {
  if (!env("WEBHOOK_SECRET") || req.headers.get("x-webhook-secret") !== env("WEBHOOK_SECRET")) {
    return new Response("unauthorized", { status: 401 });
  }
  const p = await req.json().catch(() => null);
  if (!p || p.table !== "token_gifts" || !p.record) return new Response("ignored");
  const g = p.record;
  if (g.status !== "sent" || (p.old_record && p.old_record.status === "sent")) return new Response("ignored");

  const t = THEMES[g.theme] ?? THEMES.cement;
  const tokens = Math.round(Number(g.cents) / 10).toLocaleString("en-US");
  const worth = (Number(g.cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const from = g.sender_name || "Someone";
  const site = env("SITE_URL").replace(/\/$/, "");
  const link = site ? `${site}/?gift=${encodeURIComponent(g.code)}` : "";
  const design = g.design && g.design.product
    ? `<p style="margin:14px 0 0;font:12px monospace;color:${t.sub}">DESIGN ATTACHED · ${esc([g.design.product, g.design.color, g.design.text ? `"${g.design.text}"` : ""].filter(Boolean).join(" · ")).toUpperCase()}</p>`
    : "";

  const html = `<div style="font:14px sans-serif;color:#111;max-width:520px">
    <div style="background:${t.bg};color:${t.fg};padding:28px 26px">
      <div style="font:11px monospace;letter-spacing:3px;color:${t.sub}">P.L.U.S. TOKENS · GIFT</div>
      <div style="font:600 54px sans-serif;margin:14px 0 4px">◆ ${esc(tokens)}</div>
      <div style="font:12px monospace;letter-spacing:2px;color:${t.sub}">FOR ${esc((g.recipient_name || "YOU").toUpperCase())} · FROM ${esc(from.toUpperCase())}</div>
      ${g.message ? `<p style="font-size:16px;line-height:1.5;margin:18px 0 0;white-space:pre-wrap">${esc(g.message)}</p>` : ""}
      ${design}
    </div>
    <p style="margin:20px 0 8px">${esc(from)} sent you <b>${esc(tokens)} P.L.U.S. Tokens</b> (worth $${esc(worth)}) to spend on custom apparel: design it, get it made.</p>
    ${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#111;color:#F4F2EE;padding:14px 22px;text-decoration:none;font:12px monospace;letter-spacing:2px">CLAIM YOUR TOKENS →</a></p>` : ""}
    <p style="color:#7D7B77">Or enter this code on the Tokens page: <b style="font-family:monospace;color:#111">${esc(g.code)}</b></p>
  </div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("FROM_EMAIL"), to: [g.recipient_email], subject: `${from} sent you ${tokens} P.L.U.S. Tokens`, html }),
  });
  if (!res.ok) { const t2 = await res.text(); console.error(t2); return new Response(t2, { status: 500 }); }
  return new Response("sent");
});
