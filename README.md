# PLUS Design Studio

Custom-apparel design site for PeopleLikeUsStudios™: customers design a piece, upload artwork,
and request a quote. Accounts, saved designs, uploads and quotes are stored in Supabase.

```
public/            ← the website (this is what Netlify serves)
  index.html         customizer + customer account
  admin.html         your quote dashboard (admins only)
  js/config.js       Supabase URL + anon key  ← edit this
  js/catalog.js      garments, colors, options, prices  ← edit this
supabase/
  schema.sql         database, storage and security setup (run once)
  functions/notify-new-quote/   optional email alerts
shopify/             the original Shopify section (not used by the site)
```

## Go live — step by step

### 1. Add your Supabase key
Supabase → **Project Settings → API Keys** → copy the **anon / publishable** key and paste it into
`public/js/config.js` as `supabaseAnonKey`. (Never use the `service_role` / secret key.)

### 2. Set up the database
Supabase → **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.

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
```
Open `/admin.html` and sign in to see quotes, download artwork, set prices and update status.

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
- Payments are not taken on the site yet — send a Stripe invoice/payment link for quoted jobs.
