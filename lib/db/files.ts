import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function key() {
  const secret = process.env.INTERNAL_API_KEY;
  if (!secret) throw Error("File service unavailable");
  return secret;
}
function files() {
  return createClient("http://127.0.0.1:8800", key(), {
    auth: { persistSession: false, autoRefreshToken: false },
  }).from("app_files");
}
export async function storeCapture(path: string, bytes: Buffer, mime: string) {
  return files().insert({ path, body: bytes.toString("base64"), mime });
}
export async function readCapture(path: string) {
  const { data, error } = await files()
    .select("body,mime")
    .eq("path", path)
    .maybeSingle();
  if (error || !data) return null;
  return { bytes: Buffer.from(data.body, "base64"), mime: data.mime };
}
function signature(path: string, expires: string) {
  return createHmac("sha256", key())
    .update(JSON.stringify(["capture", path, expires]))
    .digest("hex");
}
export function signedImage(path: string, seconds: number) {
  const expires = String(Math.floor(Date.now() / 1000) + seconds);
  return (
    "/api/captures?" +
    new URLSearchParams({ path, expires, signature: signature(path, expires) })
  );
}
export function allowed(path: string, expires: string, token: string) {
  return (
    /^[0-9a-f]{64}$/.test(token) &&
    /^\d{10}$/.test(expires) &&
    Number(expires) > Date.now() / 1000 &&
    timingSafeEqual(Buffer.from(token), Buffer.from(signature(path, expires)))
  );
}
