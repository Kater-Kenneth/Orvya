// Single place that creates the Supabase client (the official library, vendored in js/vendor/).
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

/** True only when real project values have been filled in (placeholders do not count). */
export function isConfigured() {
  return /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT-REF')
    && SUPABASE_ANON_KEY.length > 20 && !SUPABASE_ANON_KEY.startsWith('your-');
}

let client = null;
/** Returns the shared client, or null when the project is not configured yet (callers must handle that). */
export function getClient() {
  if (!isConfigured()) return null;
  client ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'orvya-auth' },
  });
  return client;
}
