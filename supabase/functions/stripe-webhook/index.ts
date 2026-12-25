// Supabase Edge Function: Stripe tells us when a payment went through.
// This is the ONLY place that marks a card payment as paid: order deposits
// and balances, studio quotes, Asset Store purchases, and P.L.U.S. Tokens
// (credited, or the gift sent).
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

  if (pi.metadata?.kind === "asset" && pi.metadata?.purchase_id) {
    const { data, error } = await db.rpc("plus_asset_paid", {
      p_purchase: pi.metadata.purchase_id, p_amount: pi.amount_received, p_currency: pi.currency, p_intent: pi.id,
    });
    if (error) { console.error("asset", error.message); return new Response("asset: " + error.message, { status: 500 }); }
    if (data === "amount mismatch") return new Response("amount mismatch", { status: 400 });
    return new Response("asset: " + data);
  }

  // Orders and studio quotes: the database checks the amount (incl. the
  // service fee), marks it paid and records the fee (fees.sql).
  const kind = pi.metadata?.kind;
  if (kind !== "deposit" && kind !== "balance") return new Response("not a P.L.U.S. order");
  const args = { p_kind: kind, p_amount: pi.amount_received, p_currency: pi.currency, p_intent: pi.id };
  let result;
  if (pi.metadata?.request_id) result = await db.rpc("plus_request_paid", { p_request: pi.metadata.request_id, ...args });
  else if (pi.metadata?.contract_id) result = await db.rpc("plus_contract_paid", { p_contract: pi.metadata.contract_id, ...args });
  else return new Response("not a P.L.U.S. order");
  if (result.error) { console.error("order", result.error.message); return new Response("order: " + result.error.message, { status: 500 }); }
  if (result.data === "amount mismatch") { console.error("amount mismatch", pi.id); return new Response("amount mismatch", { status: 400 }); }
  if (result.data === "not found") return new Response("order not found", { status: 404 });
  return new Response(String(result.data));
});
