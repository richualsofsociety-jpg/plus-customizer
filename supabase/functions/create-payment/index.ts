// Supabase Edge Function: starts a Stripe payment for a marketplace order,
// a studio quote, or P.L.U.S. Tokens.
//
// Orders: the browser sends only { contract_id, kind: "deposit" | "balance" }.
// The amount is read from the contract in the database (which takes its
// price from the producer's bid), so nobody can pay less than they owe.
// Only the client who accepted the bid can pay for it.
//
// Studio quotes: { request_id, kind: "deposit" | "balance" }. The amount
// comes from the quote the admin set (plus_request_due in fees.sql). Only
// the person who sent the request can pay it.
//
// Asset Store: { kind: "asset", asset_id }. The price comes from the
// assets table (assets.sql); the file unlocks when stripe-webhook confirms.
//
// Orders and studio quotes include the P.L.U.S. service fee
// (plus_fee_cents in fees.sql). Buying tokens has no fee.
//
// Tokens: { kind: "tokens", dollars: 5–2000 (1 token = 10¢; +5% at $50, +10% at $100, +15% at $250), gift?: { email, name, message,
// design, theme, sender_name } }. Tokens are only credited
// (or the gift only sent) when Stripe confirms the payment (stripe-webhook).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY   sk_test_... / sk_live_... from Stripe → Developers → API keys
//   SITE_URL            optional, e.g. https://your-site.netlify.app (limits which site may call this)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy with "Verify JWT" ON (the default).

import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const stripe = new Stripe(env("STRIPE_SECRET_KEY"), { httpClient: Stripe.createFetchHttpClient() });

const cors = {
  "Access-Control-Allow-Origin": env("SITE_URL") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (!env("STRIPE_SECRET_KEY")) return reply({ error: "Payments are not set up yet." }, 503);

  // who is asking
  const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return reply({ error: "Please sign in again." }, 401);

  const body = await req.json().catch(() => ({}));
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

  if (body.kind === "tokens") {
    // 1 token = 10 cents. The buyer picks a dollar amount; big packs get bonus tokens.
    const dollars = Number(body.dollars);
    if (!Number.isInteger(dollars) || dollars < 5 || dollars > 2000) return reply({ error: "Buy between $5 and $2,000 of tokens." }, 400);
    const cents = dollars * 100;
    const bonusPct = dollars >= 250 ? 15 : dollars >= 100 ? 10 : dollars >= 50 ? 5 : 0;
    const bonusCents = Math.round(cents * bonusPct / 100 / 10) * 10;   // whole tokens
    const tokens = (cents + bonusCents) / 10;
    let giftId: string | null = null;
    if (body.gift) {
      const g = body.gift;
      const email = String(g.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 320) return reply({ error: "Enter a valid email for who it's for." }, 400);
      if (email === String(user.email ?? "").toLowerCase()) return reply({ error: "That's your own email: buy tokens for yourself instead." }, 400);
      const design = g.design && typeof g.design === "object" ? g.design : null;
      if (design && JSON.stringify(design).length > 3000) return reply({ error: "That design is too big to attach." }, 400);
      const { data: gift, error } = await db.from("token_gifts").insert({
        sender_id: user.id,
        sender_name: String(g.sender_name ?? "").trim().slice(0, 100) || null,
        recipient_name: String(g.name ?? "").trim().slice(0, 100) || null,
        recipient_email: email,
        cents: cents + bonusCents,
        message: String(g.message ?? "").trim().slice(0, 500) || null,
        design,
        theme: ["cement", "black", "paper", "blueprint"].includes(g.theme) ? g.theme : "cement",
        funded_by: "card",
        status: "pending_payment",
      }).select("id").single();
      if (error) return reply({ error: "Couldn't start the gift: " + error.message }, 500);
      giftId = gift.id;
    }
    const { data: order, error: oerr } = await db.from("token_orders")
      .insert({ buyer_id: user.id, cents, bonus_cents: bonusCents, gift_id: giftId }).select("id").single();
    if (oerr) return reply({ error: "Couldn't start the purchase: " + oerr.message }, 500);
    const pi = await stripe.paymentIntents.create({
      amount: cents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      receipt_email: user.email ?? undefined,
      description: `P.L.U.S. Tokens${giftId ? " gift" : ""} — ${tokens.toLocaleString("en-US")} tokens` + (bonusPct ? ` (incl. ${bonusPct}% bonus)` : ""),
      metadata: { kind: "tokens", token_order_id: order.id, gift_id: giftId ?? "", buyer_id: user.id },
    });
    await db.from("token_orders").update({ stripe_payment_intent: pi.id }).eq("id", order.id);
    return reply({ clientSecret: pi.client_secret, amount: cents, currency: "usd", tokens, bonus_pct: bonusPct, order_id: order.id, gift_id: giftId });
  }

  if (body.kind === "asset") {
    const assetId = String(body.asset_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(assetId)) return reply({ error: "Unknown asset." }, 400);
    const { data: a } = await db.from("assets").select("id,title,price_cents,active").eq("id", assetId).maybeSingle();
    if (!a || !a.active) return reply({ error: "That asset isn't available." }, 404);
    const { data: owned } = await db.from("asset_purchases").select("id").eq("asset_id", a.id).eq("buyer_id", user.id).eq("status", "paid").limit(1);
    if (owned && owned.length) return reply({ error: "You already own this asset." }, 409);
    // reuse an open purchase for the same asset and price
    const { data: open } = await db.from("asset_purchases").select("*").eq("asset_id", a.id).eq("buyer_id", user.id)
      .eq("status", "pending").eq("price_cents", a.price_cents).order("created_at", { ascending: false }).limit(1);
    let purchase = open && open[0];
    if (purchase?.stripe_payment_intent) {
      try {
        const pi = await stripe.paymentIntents.retrieve(purchase.stripe_payment_intent);
        if (pi.amount === a.price_cents && !["succeeded", "canceled"].includes(pi.status)) {
          return reply({ clientSecret: pi.client_secret, amount: a.price_cents, currency: "usd", purchase_id: purchase.id });
        }
      } catch (_) { /* make a new one */ }
    }
    if (!purchase) {
      const { data: np, error: perr } = await db.from("asset_purchases")
        .insert({ asset_id: a.id, buyer_id: user.id, price_cents: a.price_cents, method: "card" }).select("*").single();
      if (perr) return reply({ error: "Couldn't start the purchase: " + perr.message }, 500);
      purchase = np;
    }
    const pi = await stripe.paymentIntents.create({
      amount: a.price_cents, currency: "usd",
      automatic_payment_methods: { enabled: true },
      receipt_email: user.email ?? undefined,
      description: `P.L.U.S. Asset Store — ${a.title}`,
      metadata: { kind: "asset", purchase_id: purchase.id, asset_id: a.id, buyer_id: user.id },
    });
    await db.from("asset_purchases").update({ stripe_payment_intent: pi.id }).eq("id", purchase.id);
    return reply({ clientSecret: pi.client_secret, amount: a.price_cents, currency: "usd", purchase_id: purchase.id });
  }

  const kind = body.kind === "balance" ? "balance" : "deposit";
  const feeFor = async (base: number) => {
    const { data, error } = await db.rpc("plus_fee_cents", { p_cents: base });
    if (error) throw new Error("fee: " + error.message);
    return Number(data) || 0;
  };

  // ── studio quote (Get It Made) ──
  if (body.request_id) {
    const requestId = String(body.request_id);
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) return reply({ error: "Unknown request." }, 400);
    const { data: r } = await db.from("production_requests").select("*").eq("id", requestId).maybeSingle();
    if (!r || r.user_id !== user.id) return reply({ error: "Request not found." }, 404);
    const { data: due, error: derr } = await db.rpc("plus_request_due_id", { p_request: r.id, p_kind: kind });
    if (derr) return reply({ error: "Payments for studio quotes aren't set up yet (run fees.sql)." }, 503);
    const base = Number(due) || 0;
    if (base < 50) return reply({ error: kind === "deposit" ? "This deposit isn't due." : "The balance isn't due." }, 409);
    const fee = await feeFor(base);
    const amount = base + fee;
    const currency = String(r.currency || "USD").toLowerCase();
    const label = "REQ-" + String(r.id).slice(0, 6).toUpperCase();
    if (r.stripe_payment_intent) {
      try {
        const pi = await stripe.paymentIntents.retrieve(r.stripe_payment_intent);
        if (pi.metadata?.kind === kind && pi.amount === amount && pi.currency === currency &&
            !["succeeded", "canceled"].includes(pi.status)) {
          return reply({ clientSecret: pi.client_secret, amount, base, fee, currency });
        }
      } catch (_) { /* create a new one */ }
    }
    const pi = await stripe.paymentIntents.create({
      amount, currency,
      automatic_payment_methods: { enabled: true },
      receipt_email: user.email ?? undefined,
      description: `P.L.U.S. studio quote ${kind} — ${label}${r.project_name ? " " + r.project_name : ""} (incl. service fee)`,
      metadata: { request_id: r.id, kind, client_id: user.id, base_cents: String(base), fee_cents: String(fee) },
    });
    await db.from("production_requests").update({ stripe_payment_intent: pi.id }).eq("id", r.id);
    return reply({ clientSecret: pi.client_secret, amount, base, fee, currency });
  }

  // ── marketplace order (contract) ──
  const contractId = String(body.contract_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) return reply({ error: "Unknown order." }, 400);

  const { data: c } = await db.from("contracts").select("*").eq("id", contractId).maybeSingle();
  if (!c || c.client_id !== user.id) return reply({ error: "Order not found." }, 404);

  const due = kind === "deposit" ? c.status === "pending_deposit" : c.status === "deposit_paid";
  if (!due) return reply({ error: kind === "deposit" ? "This deposit is already paid." : "The balance isn't due." }, 409);

  const base = Math.round(Number(kind === "deposit" ? c.deposit_amount : c.balance_amount) * 100);
  const currency = String(c.currency || "USD").toLowerCase();
  if (!(base >= 50)) return reply({ error: "This order has no amount to pay." }, 400);
  const fee = await feeFor(base);
  const amount = base + fee;

  // reuse the open payment for this order if there is one
  if (c.stripe_payment_intent) {
    try {
      const pi = await stripe.paymentIntents.retrieve(c.stripe_payment_intent);
      if (pi.metadata?.kind === kind && pi.amount === amount && pi.currency === currency &&
          !["succeeded", "canceled"].includes(pi.status)) {
        return reply({ clientSecret: pi.client_secret, amount, base, fee, currency });
      }
    } catch (_) { /* fall through and create a new one */ }
  }

  const pi = await stripe.paymentIntents.create({
    amount,
    currency,
    automatic_payment_methods: { enabled: true },
    receipt_email: user.email ?? undefined,
    description: `P.L.U.S. ${kind} — ${c.garment ?? "order"} × ${c.qty ?? ""} (${c.producer_name ?? "producer"}), incl. service fee`,
    metadata: { contract_id: c.id, job_id: c.job_id ?? "", kind, client_id: user.id, base_cents: String(base), fee_cents: String(fee) },
  });
  await db.from("contracts").update({ stripe_payment_intent: pi.id }).eq("id", c.id);
  return reply({ clientSecret: pi.client_secret, amount, base, fee, currency });
});
