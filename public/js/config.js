/*
  PLUS site configuration.

  Both values below are PUBLIC by design (Supabase calls the key "anon" or
  "publishable"). Security comes from the row-level security rules in
  supabase/schema.sql, not from hiding these.

  NEVER put the service_role / secret key in this file or anywhere in /public.
*/
window.PLUS_CONFIG = {
  supabaseUrl: 'https://ousjdasnzjnurqveimmu.supabase.co',
  supabaseAnonKey: '', // Supabase → Project Settings → API Keys → anon / publishable key

  brandName: 'PeopleLikeUsStudios',
  contactEmail: '', // shown in the footer, e.g. 'hello@yourdomain.com'
  artworkBucket: 'artwork',
  maxUploadMB: 50,
};
