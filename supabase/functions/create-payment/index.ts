// Supabase Edge Function: starts a Stripe payment for a contract.
//
// The browser sends only { contract_id, kind: "deposit" | "balance" }.
// The amount is read from the contract in the database (which takes its
// price from the producer's bid), so nobody can pay less than they owe.
// Only the client who accepted the bid can pay for it.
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
  const contractId = String(body.contract_id ?? "");
  const kind = body.kind === "balance" ? "balance" : "deposit";
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) return reply({ error: "Unknown order." }, 400);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const { data: c } = await db.from("contracts").select("*").eq("id", contractId).maybeSingle();
  if (!c || c.client_id !== user.id) return reply({ error: "Order not found." }, 404);

  const due = kind === "deposit" ? c.status === "pending_deposit" : c.status === "deposit_paid";
  if (!due) return reply({ error: kind === "deposit" ? "This deposit is already paid." : "The balance isn't due." }, 409);

  const amount = Math.round(Number(kind === "deposit" ? c.deposit_amount : c.balance_amount) * 100);
  const currency = String(c.currency || "USD").toLowerCase();
  if (!(amount >= 50)) return reply({ error: "This order has no amount to pay." }, 400);

  // reuse the open payment for this order if there is one
  if (c.stripe_payment_intent) {
    try {
      const pi = await stripe.paymentIntents.retrieve(c.stripe_payment_intent);
      if (pi.metadata?.kind === kind && pi.amount === amount && pi.currency === currency &&
          !["succeeded", "canceled"].includes(pi.status)) {
        return reply({ clientSecret: pi.client_secret, amount, currency });
      }
    } catch (_) { /* fall through and create a new one */ }
  }

  const pi = await stripe.paymentIntents.create({
    amount,
    currency,
    automatic_payment_methods: { enabled: true },
    receipt_email: user.email ?? undefined,
    description: `P.L.U.S. ${kind} — ${c.garment ?? "order"} × ${c.qty ?? ""} (${c.producer_name ?? "producer"})`,
    metadata: { contract_id: c.id, job_id: c.job_id ?? "", kind, client_id: user.id },
  });
  await db.from("contracts").update({ stripe_payment_intent: pi.id }).eq("id", c.id);
  return reply({ clientSecret: pi.client_secret, amount, currency });
});
