/*
  PLUS site configuration.

  Both values below are PUBLIC by design (Supabase calls the key "anon" or
  "publishable"). Security comes from the row-level security rules in
  supabase/schema.sql, not from hiding these.

  NEVER put the service_role / secret key in this file or anywhere in /public.
*/
window.PLUS_CONFIG = {
  supabaseUrl: 'https://ousjdasnzjnurqveimmu.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im91c2pkYXNuempudXJxdmVpbW11Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIwNzI5MzUsImV4cCI6MjA5NzY0ODkzNX0.OOHyrpJAV2K7_iTz3Fx_to7-IyZ9-XhaylYRm1YnCnI', // Supabase → Project Settings → API Keys → anon / publishable key

  brandName: 'PeopleLikeUsStudios',
  contactEmail: '', // shown in the footer, e.g. 'hello@yourdomain.com'
  artworkBucket: 'artwork',
  maxUploadMB: 50,
};
