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
  js/config.js       Supabase URL + anon key for the studio
  js/catalog.js      studio garments, colors, options, prices  ← edit this
site/original.html   the site exactly as it was handed over
tools/build_site.py  turns site/original.html into public/index.html
supabase/
  schema.sql         studio tables: profiles, designs, quotes, artwork storage (run first)
  site-schema.sql    marketplace tables: users, jobs, bids, messages, … (run second)
  functions/notify-new-quote/   optional email alerts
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
script keeps them and only adds the security rules; check the Table Editor for missing columns.)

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

## Notes
- Guests can request quotes and upload artwork without an account; files are private and only
  the uploader (if signed in) and admins can download them.
- Product prices in `catalog.js` are "starting at" display prices; the real price is set per quote in admin.
- Payments are not taken on the site yet — the deposit/credits screens run in demo mode (the page
  expects a `/api/create-payment-intent` backend that doesn't exist). Send a Stripe invoice or
  payment link for jobs until that is built.
- Saved designs, collections and graphics on the profile page are stored in the visitor's browser,
  not in Supabase, so they don't follow people to another device.
- Contact-form and notification emails go through EmailJS (service `service_4rff48n`); manage
  templates and the monthly quota at emailjs.com.
