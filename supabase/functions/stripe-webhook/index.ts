// Supabase Edge Function: Stripe tells us when a payment went through.
// This is the ONLY place that marks a card payment as paid: order deposits
// and balances, and P.L.U.S. Tokens (credited, or the gift sent).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY       same key as create-payment
//   STRIPE_WEBHOOK_SECRET   whsec_... shown when you add the endpoint in Stripe
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy with "Verify JWT" OFF (Stripe doesn't send a Supabase token;
// the Stripe signature check below is what protects it).
// Stripe → Developers → Webhooks → Add endpoint:
//   https://<project-ref>.supabase.co/functions/v1/stripe-webhook
//   events: payment_intent.succeeded, payment_intent.payment_failed

import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const stripe = new Stripe(env("STRIPE_SECRET_KEY"), { httpClient: Stripe.createFetchHttpClient() });
const crypto = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  const signature = req.headers.get("Stripe-Signature");
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, signature ?? "", env("STRIPE_WEBHOOK_SECRET"), undefined, crypto);
  } catch (err) {
    return new Response(`Bad signature: ${(err as Error).message}`, { status: 400 });
  }

  if (event.type !== "payment_intent.succeeded") return new Response("ignored");

  const pi = event.data.object as Stripe.PaymentIntent;
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

  if (pi.metadata?.kind === "tokens" && pi.metadata?.token_order_id) {
    const { data, error } = await db.rpc("plus_token_order_paid", {
      p_order: pi.metadata.token_order_id, p_amount: pi.amount_received, p_currency: pi.currency, p_intent: pi.id,
    });
    if (error) { console.error("tokens", error.message); return new Response("tokens: " + error.message, { status: 500 }); }
    if (data === "amount mismatch") return new Response("amount mismatch", { status: 400 });
    return new Response("tokens: " + data);
  }

  const contractId = pi.metadata?.contract_id;
  const kind = pi.metadata?.kind;
  if (!contractId || (kind !== "deposit" && kind !== "balance")) return new Response("not a P.L.U.S. order");

  const { data: c } = await db.from("contracts").select("*").eq("id", contractId).maybeSingle();
  if (!c) return new Response("order not found", { status: 404 });

  const owed = Math.round(Number(kind === "deposit" ? c.deposit_amount : c.balance_amount) * 100);
  if (pi.amount_received < owed || pi.currency !== String(c.currency || "USD").toLowerCase()) {
    console.error("amount mismatch", contractId, pi.amount_received, owed);
    return new Response("amount mismatch", { status: 400 });
  }

  const now = new Date().toISOString();
  const paid = Number(c.amount_paid || 0) + pi.amount_received / 100;
  if (kind === "deposit" && c.status === "pending_deposit") {
    await db.from("contracts").update({ status: "deposit_paid", deposit_paid_at: now, amount_paid: paid }).eq("id", c.id);
    if (c.job_id) await db.from("jobs").update({ status: "in_production", deposit_paid_at: now, updated_at: now }).eq("id", c.job_id);
  } else if (kind === "balance" && c.status === "deposit_paid") {
    await db.from("contracts").update({ status: "balance_paid", balance_paid_at: now, amount_paid: paid }).eq("id", c.id);
    if (c.job_id) await db.from("jobs").update({ status: "complete", updated_at: now }).eq("id", c.job_id);
  }
  return new Response("ok");
});
