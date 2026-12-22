// Supabase Edge Function: confirmation emails for the job board.
//
//   jobs INSERT        → poster: "Your project is live"         + studio alert
//   bids INSERT        → poster: "New bid on your project"      + producer: "Bid sent"
//   contracts INSERT   → client + producer: "Bid accepted, deposit due"
//   contracts UPDATE   → deposit paid / balance paid / complete: both sides
//
// Triggered by Database Webhooks (Database → Webhooks) on those tables, each with
// the HTTP header  x-webhook-secret: <WEBHOOK_SECRET>.  Deploy with Verify JWT OFF.
//
// Secrets: RESEND_API_KEY, FROM_EMAIL, WEBHOOK_SECRET, SITE_URL, NOTIFY_EMAIL (optional).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

const env = (k: string) => Deno.env.get(k) ?? "";
const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const isEmail = (v: unknown) => typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const money = (n: unknown, cur = "USD") => {
  const v = Number(n);
  if (!isFinite(v)) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD" }).format(v); } catch { return "$" + v.toFixed(2); }
};
const ref = (prefix: string, id: unknown) => prefix + "-" + String(id ?? "").replace(/-/g, "").slice(0, 6).toUpperCase();
const site = () => (env("SITE_URL") || "").replace(/\/+$/, "");

async function sendEmail(to: string, subject: string, html: string, replyTo?: string) {
  if (!isEmail(to)) return;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("FROM_EMAIL"), to: [to.trim()], subject, html, ...(isEmail(replyTo) ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

async function getRow(table: string, id: unknown) {
  if (!id) return null;
  const url = `${env("SUPABASE_URL")}/rest/v1/${table}?id=eq.${encodeURIComponent(String(id))}&select=*`;
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) return null;
  const rows = await res.json();
  return rows[0] ?? null;
}

// One look for every email: off-white, black, mono labels.
function layout(kicker: string, title: string, body: string, cta?: { label: string; href: string }) {
  return `<div style="background:#F4F2EE;padding:28px 16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #111">
    <div style="padding:14px 22px;border-bottom:1px solid #111;font:12px Menlo,monospace;letter-spacing:.14em">[P.L.U.S.]&trade;</div>
    <div style="padding:24px 22px">
      <div style="font:11px Menlo,monospace;letter-spacing:.16em;color:#7D7B77;margin-bottom:8px">${esc(kicker)}</div>
      <h1 style="font-size:24px;font-weight:500;margin:0 0 14px;line-height:1.25">${esc(title)}</h1>
      ${body}
      ${cta && cta.href ? `<p style="margin:22px 0 0"><a href="${esc(cta.href)}" style="display:inline-block;background:#111;color:#F4F2EE;text-decoration:none;padding:13px 20px;font:12px Menlo,monospace;letter-spacing:.12em">${esc(cta.label)} &rarr;</a></p>` : ""}
    </div>
    <div style="padding:14px 22px;border-top:1px solid #C4C1BA;font-size:12px;color:#7D7B77">PeopleLikeUsStudios&trade; · Hollywood, CA · You're getting this because of activity on your P.L.U.S. account.</div>
  </div></div>`;
}
const table = (rows: [string, unknown][]) =>
  `<table style="font-size:14px;border-collapse:collapse;width:100%;margin:6px 0 4px">${rows
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#7D7B77;border-bottom:1px dashed #C4C1BA;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;border-bottom:1px dashed #C4C1BA"><b>${esc(v)}</b></td></tr>`)
    .join("")}</table>`;
const steps = (items: string[]) =>
  `<div style="margin-top:18px;font:11px Menlo,monospace;letter-spacing:.14em;color:#7D7B77">WHAT HAPPENS NEXT</div><ol style="padding-left:18px;margin:8px 0 0;font-size:14px;line-height:1.7">${items.map((s) => `<li>${s}</li>`).join("")}</ol>`;
const p = (html: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 10px">${html}</p>`;

async function onJob(job: Record<string, any>) {
  const r = ref("JOB", job.id);
  const rows: [string, unknown][] = [
    ["Reference", r], ["Garment", job.garment], ["Quantity", job.qty ? `${job.qty} units` : ""],
    ["Method", job.method], ["Timeline", job.timeline], ["Color", job.color_name || job.color_hex], ["Budget", job.budget],
  ];
  await sendEmail(job.customer_email, `Your project is live · ${job.garment || "P.L.U.S."} × ${job.qty || ""}`.trim(),
    layout("// JOB POSTED · " + r, "Your project is live.",
      p(`Hi ${esc(job.customer_name || "there")}, verified producers can now see your project and send bids.`) + table(rows) +
      steps([
        "Verified producers review it. Most bids come in within 24–48 hours.",
        "We email you every time a bid arrives.",
        "Compare price, turnaround and the <b>✓ Verified</b> badge, then accept the one you like.",
        "Pay the 50% deposit securely and production starts.",
      ]),
      { label: "VIEW MY PROJECT", href: site() ? site() + "/#jobs" : "" }));
  if (isEmail(env("NOTIFY_EMAIL"))) {
    await sendEmail(env("NOTIFY_EMAIL"), `New job ${r}: ${job.garment || ""} × ${job.qty || ""}`,
      layout("// NEW JOB", `${job.garment || "Job"} × ${job.qty || "?"}`, table([["Posted by", `${job.customer_name || ""} <${job.customer_email || ""}>`], ...rows]) +
        (job.notes ? p(`<span style="white-space:pre-wrap">${esc(job.notes)}</span>`) : "")), job.customer_email);
  }
}

async function onBid(bid: Record<string, any>) {
  const job = await getRow("jobs", bid.job_id);
  const r = ref("JOB", bid.job_id);
  const cur = job?.currency || "USD";
  const total = job?.qty && bid.price_per_unit ? money(Number(bid.price_per_unit) * Number(job.qty), cur) : "";
  const rows: [string, unknown][] = [
    ["Project", job ? `${job.garment || ""} × ${job.qty || ""} · ${r}` : r],
    ["Producer", bid.producer_name], ["Price", bid.price_per_unit ? `${money(bid.price_per_unit, cur)} / unit` : ""],
    ["Total", total], ["Turnaround", bid.turnaround_days ? `${bid.turnaround_days} days` : ""],
  ];
  if (job && isEmail(job.customer_email)) {
    await sendEmail(job.customer_email, `New bid on your ${job.garment || "project"}: ${money(bid.price_per_unit, cur)}/unit`,
      layout("// NEW BID · " + r, `${bid.producer_name || "A producer"} sent you a bid.`,
        table(rows) + (bid.note ? p(`<i>&ldquo;${esc(String(bid.note).slice(0, 600))}&rdquo;</i>`) : "") +
        steps(["Open your project to compare every bid side by side.", "Accept the one you want: we create the contract for both of you.", "Pay the 50% deposit to start production."]),
        { label: "COMPARE BIDS", href: site() ? site() + "/#jobs" : "" }));
  }
  await sendEmail(bid.producer_contact, `Bid sent · ${job?.garment || "project"} ${r}`,
    layout("// BID SENT · " + r, "Your bid is in.",
      p("The client has been notified. We'll email you the moment they accept.") + table(rows) +
      steps(["The client compares bids. Verified producers are shown first.", "If they accept, you get the contract and the deposit is collected for you.", "Start production once the deposit is paid."])));
}

async function onContract(c: Record<string, any>, old: Record<string, any> | null) {
  const r = "PO-" + String(c.id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase();
  const cur = c.currency || "USD";
  const rows: [string, unknown][] = [
    ["Purchase order", r + " (download it in Dashboard → Orders)"], ["Garment", `${c.garment || ""} × ${c.qty || ""}`], ["Method", c.method],
    ["Client", c.client_name], ["Producer", c.producer_name],
    ["Price", c.price_per_unit ? `${money(c.price_per_unit, cur)} / unit` : ""], ["Total", money(c.total_amount, cur)],
    ["Deposit (50%)", money(c.deposit_amount, cur)], ["Balance", money(c.balance_amount, cur)],
  ];
  const dash = site() ? site() + "/#profile" : "";
  if (!old) {
    await sendEmail(c.client_email, `Bid accepted · deposit due · ${r}`,
      layout("// CONTRACT CREATED · " + r, `You hired ${c.producer_name || "your producer"}.`,
        table(rows) + steps([`Pay the ${money(c.deposit_amount, cur)} deposit in <b>Dashboard → Orders</b> (card or tokens).`, "Your producer starts production once it clears.", "Pay the balance when your order is finished."]),
        { label: "PAY DEPOSIT", href: dash }), c.producer_email);
    await sendEmail(c.producer_email, `Your bid was accepted · ${r}`,
      layout("// BID ACCEPTED · " + r, `${c.client_name || "The client"} accepted your bid.`,
        table(rows) + steps(["The client pays the 50% deposit through P.L.U.S.", "We email you as soon as it's paid: that's your green light to start.", "Mark progress in your dashboard; the balance is collected at the end."]),
        { label: "VIEW ORDER", href: dash }), c.client_email);
    return;
  }
  if (c.status === old.status) return;
  const both = async (subject: string, kicker: string, title: string, msgClient: string, msgProducer: string) => {
    await sendEmail(c.client_email, subject, layout(kicker, title, p(msgClient) + table(rows), { label: "VIEW ORDER", href: dash }));
    await sendEmail(c.producer_email, subject, layout(kicker, title, p(msgProducer) + table(rows), { label: "VIEW ORDER", href: dash }));
  };
  if (c.status === "deposit_paid") {
    await both(`Deposit paid · production can start · ${r}`, "// DEPOSIT PAID · " + r, "Deposit paid. Production is a go.",
      `We received your ${money(c.deposit_amount, cur)} deposit. ${esc(c.producer_name || "Your producer")} can start now.`,
      `${esc(c.client_name || "The client")} paid the ${money(c.deposit_amount, cur)} deposit. You're clear to start production.`);
  } else if (c.status === "paid_in_full" || c.status === "balance_paid") {
    await both(`Paid in full · ${r}`, "// PAID IN FULL · " + r, "Order paid in full.",
      "Thanks, your order is fully paid.", `${esc(c.client_name || "The client")} paid the balance. The order is fully paid.`);
  } else if (c.status === "complete") {
    await both(`Order complete · ${r}`, "// COMPLETE · " + r, "Order complete.",
      "Your order is marked complete. We'd love to see it: tag us when it drops.", "This order is marked complete. Nice work.");
  }
}

Deno.serve(async (req) => {
  if (!env("WEBHOOK_SECRET") || req.headers.get("x-webhook-secret") !== env("WEBHOOK_SECRET")) {
    return new Response("unauthorized", { status: 401 });
  }
  const payload = await req.json().catch(() => null);
  if (!payload || !payload.record) return new Response("ignored");
  try {
    if (payload.table === "jobs" && payload.type === "INSERT") await onJob(payload.record);
    else if (payload.table === "bids" && payload.type === "INSERT") await onBid(payload.record);
    else if (payload.table === "contracts" && payload.type === "INSERT") await onContract(payload.record, null);
    else if (payload.table === "contracts" && payload.type === "UPDATE") await onContract(payload.record, payload.old_record ?? null);
    else return new Response("ignored");
  } catch (e) {
    console.error(e);
    return new Response(String(e instanceof Error ? e.message : e), { status: 500 });
  }
  return new Response("ok");
});
