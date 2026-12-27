// Browser calls use same-origin login endpoints. Server data calls stay on loopback.
export function supabaseUrl() {
  return typeof window === "undefined"
    ? "http://127.0.0.1:8800"
    : window.location.origin;
}
export function supabasePublishableKey() {
  return "sb_publishable_ai-desloper_local";
}
export function supabaseSecretKey() {
  return process.env.INTERNAL_API_KEY;
}
export function hasSupabaseAuth() {
  return true;
}
