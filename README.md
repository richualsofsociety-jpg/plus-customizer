# P.L.U.S. — PeopleLikeUsStudios™

The full P.L.U.S. site: the production marketplace (job board, bids, producers, design
marketplace, collections, profiles, contact, producer applications, admin) plus the Design Studio,
where customers design a piece, upload artwork and request a quote. Data lives in Supabase.

```
public/            ← the website (this is what Netlify serves)
  index.html         the full site — GENERATED, don't edit by hand (see below)
  studio.html        the Design Studio customizer (shown inside index.html's Design Studio page)
  admin.html         studio quote dashboard (admins only)
  js/site-fixes.js   repairs + security for index.html (accounts, admin lock, safe rendering)
  js/payments.js     Stripe checkout for deposits/balances + the dashboard Orders tab
  js/mockups.js      the garment mockups (drawn in code, any colour)
  js/requests.js     "Get It Made" production request form + the admin REQUESTS tab
  js/trust.js        confirmations, "Your projects & bids", verified producers, roles, footer, Privacy + Terms
  js/po.js           branded purchase orders (PO-XXXXXXXX) for every order, printable / Save as PDF
  js/work.js         "What we make" lookbook on the homepage (photos in img/work/, markup in site/work-section.html)
  img/               logo files, tab icons, link-preview image, work photos
  js/hero-reel.js    the 12-second homepage hero video, drawn in code (reel.html plays it full screen)
  js/tokens.js       P.L.U.S. Tokens: top up, gift cards, redeem, pay orders with tokens + the admin TOKENS tab
  js/config.js       Supabase URL + anon key for the studio
  js/catalog.js      studio garments, colors, options, prices  ← edit this
site/original.html   the site exactly as it was handed over
tools/build_site.py  turns site/original.html into public/index.html
supabase/
  schema.sql         studio tables: profiles, designs, quotes, artwork storage (run first)
  site-schema.sql    marketplace tables: users, jobs, bids, messages, … (run second)
  payments.sql       payment rules: prices come from bids, only Stripe marks orders paid (run third)
  requests.sql       production requests, the sourcing sheet and the private "requests" file bucket (run fourth)
  tokens.sql         P.L.U.S. Tokens: balances, gifts, token purchases (run fifth)
  trust.sql          "Verified by the P.L.U.S. Institute Board" for producers (run sixth)
  studio-po.sql      line items + turnaround on studio quotes, for studio purchase orders (run seventh)
  functions/create-payment/     starts a Stripe payment for an order (server decides the amount)
  functions/stripe-webhook/     Stripe confirms the payment → order marked paid
  functions/notify-new-quote/   optional email alerts
  functions/notify-request/     email alert + customer confirmation for each production request
  functions/notify-gift/        emails a token gift card to the person it's for
  functions/notify-marketplace/ job posted / new bid / bid accepted / deposit paid emails
shopify/             the original Shopify section (not used by the site)
```

### Editing the main site
`public/index.html` is built from `site/original.html`. To change the site, edit
`site/original.html` (or replace it with a new export), then run `python3 tools/build_site.py`.
The script stops with a message if one of its repairs no longer matches the file.

## Go live — step by step

### 1. Add your Supabase key
Supabase → **Project Settings → API Keys** → copy the **anon / publishable** key and paste it into
`public/js/config.js` as `supabaseAnonKey`. (Never use the `service_role` / secret key.)

### 2. Set up the database
Supabase → **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
Then a new query with all of `supabase/site-schema.sql` → **Run**.

The site reads and writes these tables straight from the browser, so the security rules in these
two files are what keep people's emails, messages and applications private. Run both before
sending anyone to the site. (If tables with these names already exist from an earlier setup, the
scripts keep their data, add any missing columns, and replace their old access rules.
After changing a table in these files, run `python3 tools/sql_backfill.py`.)

### 3. Point Supabase at your site
Supabase → **Authentication → URL Configuration**:
- **Site URL**: your Netlify address, e.g. `https://plus-studio.netlify.app`
- **Redirect URLs**: add the same address (and your custom domain later)

This makes confirmation and password-reset emails link back to your site.

### 4. Deploy on Netlify
**Option A — drag and drop:** Netlify → **Add new site → Deploy manually** → drag the `public` folder
(or the zip) onto the page.

**Option B — auto-deploy from GitHub (recommended):** Netlify → **Add new site → Import from Git** →
pick this repo. `netlify.toml` already tells Netlify to publish `public/` with no build step.
Every push then updates the site.

### 5. Make yourself an admin
On the live site click **Sign in → Sign up**, confirm your email, then run in the SQL Editor:
```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'YOUR-EMAIL');
update public.users set role = 'admin'
where id = (select id from auth.users where email = 'YOUR-EMAIL');
```
Sign out and back in. The **ADMIN** button appears in the top bar (marketplace control center),
and `/admin.html` shows studio quotes, artwork downloads, prices and status.

### 6. Real email sending (before launch)
Supabase's built-in email only sends a few messages per hour. Create a free account at
[resend.com](https://resend.com), verify your domain, then Supabase → **Authentication → Emails → SMTP Settings** →
enable custom SMTP with Resend's SMTP details.

### 7. Optional: email alert for every new quote
1. Supabase → **Edge Functions → Deploy a new function → Via editor**, name it `notify-new-quote`,
   paste `supabase/functions/notify-new-quote/index.ts`, and turn **off** "Verify JWT".
2. **Edge Functions → Secrets**: add `RESEND_API_KEY`, `NOTIFY_EMAIL` (your inbox),
   `FROM_EMAIL` (e.g. `PLUS Studio <quotes@yourdomain.com>`), `WEBHOOK_SECRET` (any long random text),
   `SITE_URL` (your site address).
3. **Database → Webhooks → Create**: table `quotes`, event **Insert**, type **Supabase Edge Function**
   → `notify-new-quote`, and add the HTTP header `x-webhook-secret` with your `WEBHOOK_SECRET` value.

Until this is set up, new quotes still appear in `/admin.html` and in Supabase → Table Editor → `quotes`.

### 8. Take real payments (Stripe)
How it works: a client accepts a producer's bid → an order is created at the bid's price →
**Dashboard → Orders → Pay deposit** (50%) → production starts → **Pay balance** (50%).
Card details go straight to Stripe. Keys never go in the website files except the
publishable `pk_...` key, which is public by design.

1. **Database:** Supabase → SQL Editor → paste all of `supabase/payments.sql` → **Run**.
2. **Secret key:** Stripe → **Developers → API keys** → copy the **Secret key** (`sk_test_...` while
   testing). Supabase → **Edge Functions → Secrets** → add `STRIPE_SECRET_KEY` with that value.
   Optionally add `SITE_URL` = your site address.
3. **Payment function:** Supabase → **Edge Functions → Deploy a new function → Via editor**, name it
   `create-payment`, paste `supabase/functions/create-payment/index.ts`, keep **Verify JWT on**, deploy.
4. **Webhook function:** deploy another one named `stripe-webhook` with
   `supabase/functions/stripe-webhook/index.ts`, and turn **Verify JWT off** (Stripe's signature
   protects it instead).
5. **Tell Stripe about it:** Stripe → **Developers → Webhooks → Add endpoint**
   `https://ousjdasnzjnurqveimmu.supabase.co/functions/v1/stripe-webhook`, events
   `payment_intent.succeeded` and `payment_intent.payment_failed`. Copy its **Signing secret**
   (`whsec_...`) into Supabase Edge Function Secrets as `STRIPE_WEBHOOK_SECRET`.
6. **Test:** accept a bid on a test job, pay with card `4242 4242 4242 4242`, any future date, any CVC.
   The order should switch to **IN PRODUCTION** within a few seconds.
7. **Go live:** in Stripe switch off test mode, then repeat steps 2 and 5 with the live secret
   key and a live webhook, and paste your `pk_live_...` key into `STRIPE_KEY` at the top of
   `public/js/payments.js`. Test and live keys must match.

Money is held in your Stripe account; paying producers out is done from Stripe for now
(Stripe Connect payouts can be added later).

### 9. Production requests ("Get It Made")
Customers fill in a 6-step form (project → garment → sizes → decoration → files & timing →
contact) from **Get It Made** in the top bar, the homepage, any product page, or the Design
Studio. No account needed. Their photos and artwork upload to a private bucket.
You work them in **ADMIN → REQUESTS**: spec sheet, files, a sourcing sheet (supplier, unit cost,
qty, lead time, status) that works out cost, margin and a suggested quote, plus
**Copy supplier brief** (the spec without the customer's details, ready to send to suppliers).

1. **Database:** Supabase → SQL Editor → paste all of `supabase/requests.sql` → **Run**.
2. **Optional email alerts** (needs Resend, step 6): deploy a function named `notify-request` with
   `supabase/functions/notify-request/index.ts`, **Verify JWT off**; add the secrets from step 7
   (`RESEND_API_KEY`, `NOTIFY_EMAIL`, `FROM_EMAIL`, `WEBHOOK_SECRET`, `SITE_URL`); then
   **Database → Webhooks → Create**: table `production_requests`, event **Insert**, type
   **Supabase Edge Function** → `notify-request`, header `x-webhook-secret` = your `WEBHOOK_SECRET`.

Without step 2, requests still appear in **ADMIN → REQUESTS** (with a count of new ones).

### 10. P.L.U.S. Tokens (credit + gifts)
**1 token = 10¢** of P.L.U.S. credit ($1 = 10 tokens). Packs are $10 / $25 / $50 / $100 / $250 or a custom
$5–$2,000, and card purchases of $50+ get **bonus tokens**: +5% at $50, +10% at $100, +15% at $250 and up
(so $100 buys ◆ 1,100). The database stores value in cents (`tokens = cents / 10`); the bonus is saved on each
purchase (`token_orders.bonus_cents`) and Admin → Tokens shows how many bonus tokens you've given.
From **Tokens** in the top bar people can:
- **Top up** their own balance by card (Stripe).
- **Send a gift** to anyone's email: pick an amount, write a note, choose a card style, attach their
  Design Studio design, and pay by card or from their own balance. They get a claim link to share.
- **Redeem a code**: the claim link opens the gift card; signing in adds the tokens to their balance.
- **Pay with tokens**: in **Dashboard → Orders**, a deposit or balance can be paid with tokens.
- Unclaimed gifts can be cancelled from the history; the tokens go back to the sender.

You see everything in **ADMIN → TOKENS** (sales, balances, gifts, spending) and can give or take back
tokens there (refunds, promos, welcome credit).

1. **Database:** Supabase → SQL Editor → paste all of `supabase/tokens.sql` → **Run**.
   (Run `payments.sql` and `requests.sql` first if you haven't.)
2. **Redeploy** `create-payment` and `stripe-webhook` with the new code from
   `supabase/functions/…/index.ts` (they now handle token purchases too). Same settings as before.
3. **Optional gift emails** (needs Resend, step 6): deploy `notify-gift` from
   `supabase/functions/notify-gift/index.ts`, **Verify JWT off**, secrets `RESEND_API_KEY`,
   `FROM_EMAIL`, `WEBHOOK_SECRET`, `SITE_URL`; then **Database → Webhooks → Create**: table
   `token_gifts`, events **Insert** and **Update**, type **Supabase Edge Function** → `notify-gift`,
   header `x-webhook-secret` = your `WEBHOOK_SECRET`. Then set `GIFT_EMAILS = true` at the top of
   `public/js/tokens.js` so the site says "we emailed them".

Without step 3, gifts still work: the sender gets a claim link to send themselves.
Tokens never expire. California law lets people cash out gift balances under $10 if they ask,
so handle those requests through ADMIN → TOKENS (take back) plus a Stripe refund.

### 11. Trust: verified producers, confirmations, legal pages
- **Verified by the P.L.U.S. Institute Board.** Only you (admin) can give the ✓ Verified badge:
  approve an application in **ADMIN → APPLICATIONS** (it verifies that person's account), or use
  **✓ Verify / Remove badge** in **ADMIN → PRODUCERS**. Verified producers appear in the public
  **Producers** directory (no emails shown) and their bids are listed first.
- **Confirmations.** "Job posted", "Bid sent" and "Bid accepted" screens with what happens next.
- **Your projects & bids** in **Dashboard → Job Board**: every real job a creator posted, its bids
  (verified first) and an **Accept** button.
- **Footer** on every page, **Privacy Policy** and updated **Terms** (payments, tokens, uploads,
  verification). Have a lawyer read them before launch.
- The **Meta Pixel** now switches off for visitors who opt out ("Your privacy choices" in the footer)
  or whose browser sends Global Privacy Control.

1. **Database:** Supabase → SQL Editor → paste all of `supabase/trust.sql` → **Run**.
2. **Optional emails** (needs Resend, step 6): deploy `notify-marketplace` from
   `supabase/functions/notify-marketplace/index.ts`, **Verify JWT off**, secrets `RESEND_API_KEY`,
   `FROM_EMAIL`, `WEBHOOK_SECRET`, `SITE_URL`, `NOTIFY_EMAIL`. Then **Database → Webhooks → Create**
   four times, each type **Supabase Edge Function** → `notify-marketplace`, header
   `x-webhook-secret` = your `WEBHOOK_SECRET`:
   `jobs` (Insert), `bids` (Insert), `contracts` (Insert) and `contracts` (Update).
   Then set `MARKETPLACE_EMAILS = true` at the top of `public/js/trust.js`.

### 12. Hero video
The homepage hero plays a 12-second loop: **Design it** (a hoodie runs through colorways and gets a
PLUS LA print) → **Post it** (the job card, bids come in, the verified bid is accepted) → **Get it made**
(the production line counts to 50) → the [P.L.U.S.] end card. It is drawn in code from the site's
garment mockups, so it is sharp at any size, weighs almost nothing, pauses when scrolled away, has a
pause button and stays still for visitors who turn on "reduce motion".

- `media/plus-hero-reel-1080p.mp4`: the same reel as a 1920×1080 video (YouTube, website, ads).
- `media/plus-hero-reel-vertical-1080x1920.mp4`: vertical 9:16 for Instagram Reels, Stories and TikTok
  (`/reel.html?v=1` plays the vertical layout).
- `/reel.html` plays it full screen (good for screen-recording or a display in the studio).
- To change the words, colors or garments, edit the top of `public/js/hero-reel.js`
  (`COLORS`, `PRINT`, `LINE`, `BIDS`).
- When you have real footage: put `hero.mp4` in `public/media/` and replace the `<div id="hx-reel">`
  in the hero with `<video src="/media/hero.mp4" autoplay muted loop playsinline></video>`.

### 13. Logo and "What we make"
- The P.L.U.S. smile logo is in the nav, footer, browser tab, phone home-screen icon, link previews
  (`img/og-image.jpg`) and the end of the hero videos. Files are in `public/img/`.
- The homepage has the **DREAM + DECIDE + DESIGN** banner and a **What we make** lookbook (filters for
  apparel, hardware, stage, rugs and flags; click a photo to enlarge). To add a photo: put a JPG in
  `public/img/work/`, copy one `<figure class="wk-card">` block in `site/work-section.html`, then run
  `python3 tools/build_site.py`.

### 14. Purchase orders
Every order gets a purchase order in the P.L.U.S. house style (smile logo, PO number, date, turnaround,
to/from, project, design reference, price table with deposit and balance, notes, signature).
Open it from **Dashboard → Orders → PURCHASE ORDER ↓** or from the "bid accepted" window, then press
**Download PDF** (the browser's "Save as PDF") or **Print**. The client, the producer and admins can open it.
The PO number is `PO-` + the first 8 characters of the order id, and the order emails show the same number
(redeploy `notify-marketplace` to get that).

**Studio quotes** (Get It Made requests P.L.U.S. produces itself) get POs too, numbered `PO-S` + 7 characters.
1. Run `supabase/studio-po.sql` once in the Supabase SQL Editor (adds `quote_items` and `quote_turnaround`; only admins can set them).
2. Admin → Requests → pick a request. Under **Purchase order**, press **Fill from request** (or **+ Line**), set prices and a
   turnaround, then **Preview PO**. Leave the lines empty to show one line for the whole quote. If the lines don't add up to
   the quote total, the PO adds the difference as "Other costs" or "Discount". Save.
3. Once the status is **Quoted** or later, the customer sees a "Studio quote" card in Dashboard → Orders with a
   **PURCHASE ORDER ↓** button (they need to have sent the request while signed in).
Long POs tighten their spacing to fit one Letter page; very long ones print over several pages.

### 15. Service fee and paying studio quotes
P.L.U.S. earns a **5% service fee** on every production payment: deposits and balances for marketplace orders and
for studio quotes, by card or with tokens. Producers get their full price. Buying tokens has no fee; the fee
applies when tokens are spent on production. Checkout shows the fee as its own line before anyone pays.
1. Run `supabase/fees.sql` once in the Supabase SQL Editor (eighth script; safe to rerun).
2. Redeploy `create-payment` and `stripe-webhook` (the amount checks now include the fee and studio quotes).
3. Customers see **APPROVE & PAY DEPOSIT** on a quoted studio request in Dashboard → Orders, then **PAY BALANCE**
   before shipping. Paying the deposit moves the request to **In production**.
- **Change the fee:** edit the number in `plus_fee_pct()` at the top of `fees.sql` and run it again. Checkout,
  card payments and token payments all read it from there. Also update the "5%" wording on the homepage Join
  section, How it works step 3, and the Terms ("Service fee").
- **Revenue:** every fee collected is a row in the `platform_fees` table (Supabase → Table Editor). Only admins can read it.

### 16. Asset Store (design assets sold by P.L.U.S.)
The Marketplace page is now the **Asset Store**: graphics, tech packs, mockups, patterns and brand kits made by
P.L.U.S. People pay by card or with tokens (no service fee on assets) and download from **My library**.
Files are private: only admins and buyers can download them, through a link that expires after 5 minutes.
1. Run `supabase/assets.sql` once (ninth script; creates the tables and two storage buckets: `asset-previews`, public,
   and `asset-files`, private).
2. Redeploy `create-payment` and `stripe-webhook`.
3. Admin → **ASSETS**: add a title, category, price, the files included, a description, a preview image and the file
   to sell (use a ZIP for several files, up to 500 MB). Tick **Live in the store** to publish. An asset can't go live
   without its file.
- Sales show at the top of Admin → ASSETS. The license is in the Terms ("Asset Store").

## Notes
- Guests can request quotes and upload artwork without an account; files are private and only
  the uploader (if signed in) and admins can download them.
- Product prices in `catalog.js` are "starting at" display prices; the real price is set per quote in admin.
- Job deposits and balances are real Stripe payments once step 8 is done. Buying graphics in the
  marketplace and buying credits are still demo screens.
- Saved designs, collections and graphics on the profile page are stored in the visitor's browser,
  not in Supabase, so they don't follow people to another device.
- Contact-form and notification emails go through EmailJS (service `service_4rff48n`); manage
  templates and the monthly quota at emailjs.com.
