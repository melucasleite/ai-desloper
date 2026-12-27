import { createHmac } from "node:crypto";
// Only the server can request the restricted backend role.
function serviceToken() {
  const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const data =
    encode({ alg: "HS256", typ: "JWT" }) +
    "." +
    encode({ role: "app_backend", exp: Math.floor(Date.now() / 1000) + 60 });
  return (
    data +
    "." +
    createHmac("sha256", cfg.secret).update(data).digest("base64url")
  );
}
import { spawn } from "node:child_process";
import http from "node:http";
const app = "ai-desloper";
const {
  NEON_TRIAL_APP,
  NEON_TRIAL_CONFIG,
  NEON_LIVE_CONFIG,
  VERCEL_ENV,
  PORT,
} = process.env;
const live = VERCEL_ENV === "production";
if (
  !live &&
  (VERCEL_ENV !== "preview" || NEON_TRIAL_APP !== app || NEON_LIVE_CONFIG)
)
  throw Error("Missing isolated preview environment");
const cfg = JSON.parse((live ? NEON_LIVE_CONFIG : NEON_TRIAL_CONFIG) || "{}");
const site = live ? "https://www.aidesloper.app" : "http://127.0.0.1:3000";
if (
  !/^[a-f0-9]{64}$/.test(cfg.internal) ||
  cfg.app !== app ||
  !/^[a-f0-9]{96}$/.test(cfg.secret)
)
  throw Error("Invalid service configuration");
for (const role of ["auth", "rest"]) {
  const url = new URL(cfg[role]);
  if (
    !url.hostname.endsWith(".neon.tech") ||
    url.hostname !== cfg.host ||
    url.pathname !== "/" + cfg.db ||
    !cfg.db.startsWith(
      (live ? "live_" : "test_") + app.replaceAll("-", "_") + "_",
    ) ||
    url.username !== cfg.db + "_" + role ||
    url.searchParams.get("sslmode") !== "verify-full"
  )
    throw Error("Incorrect database");
}
const children = [];
let closing = false;
function stop(code) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 750).unref();
}
process.on("SIGTERM", () => stop(0));
function start(binary, args, env) {
  const child = spawn(binary, args, {
    env: { PATH: "/usr/local/bin:/usr/bin:/bin", ...env },
    stdio: "ignore",
  });
  children.push(child);
  child.on("exit", () => {
    if (!closing) {
      console.error(binary, "stopped");
      stop(1);
    }
  });
}
// Public pages, assets and crawler traffic do not need a Postgres connection.
// Share startup between concurrent requests, including server-side requests.
let backendStartup;
function ensureBackend() {
  return (backendStartup ??= startBackend());
}
async function startBackend() {
  start("auth", [], {
    GOTRUE_API_HOST: "127.0.0.1",
    GOTRUE_API_PORT: "9999",
    API_EXTERNAL_URL: site + "/auth/v1",
    GOTRUE_DB_DRIVER: "postgres",
    GOTRUE_DB_DATABASE_URL: cfg.auth,
    GOTRUE_DB_NAMESPACE: "auth",
    GOTRUE_SITE_URL: site,
    GOTRUE_JWT_SECRET: cfg.secret,
    GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
    GOTRUE_DISABLE_SIGNUP: live ? "false" : "true",
    GOTRUE_MAILER_AUTOCONFIRM: "true",
    GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
    GOTRUE_LOG_LEVEL: "error",
    GOTRUE_DB_MAX_POOL_SIZE: "3",
    GOTRUE_DB_MAX_IDLE_POOL_SIZE: "0",
  });
  start("postgrest", [], {
    PGRST_DB_URI: cfg.rest + "&sslrootcert=/etc/ssl/certs/ca-certificates.crt",
    PGRST_DB_ANON_ROLE: "anon",
    PGRST_DB_SCHEMAS: "public",
    PGRST_JWT_SECRET: cfg.secret,
    PGRST_SERVER_HOST: "127.0.0.1",
    PGRST_SERVER_PORT: "3001",
    PGRST_DB_CHANNEL_ENABLED: "false",
    PGRST_DB_POOL: "3",
    PGRST_DB_POOL_MAX_IDLETIME: "10",
    PGRST_LOG_LEVEL: "error",
  });
  const ready = await Promise.all([9999, 3001].map(waitForService));
  if (!ready.every(Boolean)) {
    stop(1);
    return false;
  }
  return true;
}
async function waitForService(port) {
  for (let i = 0; i < 100; i++) {
    const r = await fetch(
      "http://127.0.0.1:" +
        port +
        (port === 9999 ? "/health" : port === 3000 ? "/login" : "/"),
      { redirect: "manual", signal: AbortSignal.timeout(1500) },
    ).catch(() => null);
    if (r) {
      await r.body?.cancel();
      if (r.status < 400) return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  console.error("Startup failed on port", port);
  return false;
}
start("node", ["server.js"], {
  NODE_ENV: "production",
  INTERNAL_API_KEY: cfg.internal,
  ...(live && {
    AI_GATEWAY_API_KEY: process.env.AI_GATEWAY_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  }),
  HOSTNAME: "127.0.0.1",
  PORT: "3000",
  NEXT_TELEMETRY_DISABLED: "1",
});
async function relay(req, res, port, path, headers) {
  if (port !== 3000 && !(await ensureBackend())) {
    res.writeHead(503);
    res.end();
    return;
  }
  if (res.destroyed) return;
  const upstream = http.request(
    { host: "127.0.0.1", port, path, method: req.method, headers },
    (r) => {
      if (port === 3000 && r.headers.location) {
        const target = new URL(r.headers.location, "http://localhost:3000");
        if (
          ["127.0.0.1", "localhost", "0.0.0.0"].includes(target.hostname) &&
          !target.pathname.startsWith("//")
        ) {
          r.headers.location = target.pathname + target.search + target.hash;
        }
      }
      if (port !== 3000) r.headers["cache-control"] = "private, no-store";
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(503);
    res.end();
  });
  req.pipe(upstream);
}
function backend(req, res, internal) {
  const full = req.url;
  const route = full.split("?")[0];
  const token =
    route === "/auth/v1/token" &&
    req.method === "POST" &&
    ["password", "refresh_token"].includes(
      new URL(full, "http://local").searchParams.get("grant_type"),
    );
  const session =
    (live && route === "/auth/v1/signup" && req.method === "POST") ||
    (route === "/auth/v1/user" && req.method === "GET") ||
    (route === "/auth/v1/logout" && req.method === "POST");
  const rest =
    (internal && /^\/rest\/v1\/[a-z_][a-z0-9_]*$/.test(route)) || false;
  if (!(token || session || rest)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const headers = {};
  for (const k of [
    "accept",
    "authorization",
    "content-type",
    "content-length",
    "prefer",
    "range",
    "accept-profile",
    "content-profile",
    "x-supabase-api-version",
  ])
    if (req.headers[k]) headers[k] = req.headers[k];
  if (headers.authorization === "Bearer sb_publishable_" + app + "_local")
    delete headers.authorization;
  if (internal && rest && headers.authorization === "Bearer " + cfg.internal)
    headers.authorization = "Bearer " + serviceToken();
  relay(req, res, rest ? 3001 : 9999, full.slice(8), headers);
}
http
  .createServer((req, res) => backend(req, res, true))
  .listen(8800, "127.0.0.1");
if (!(await waitForService(3000))) stop(1);
else
  http
    .createServer((req, res) => {
      if (req.url.startsWith("/auth/v1/")) {
        if (
          req.headers.origin &&
          req.headers.origin !== "https://" + req.headers.host
        ) {
          res.writeHead(403);
          res.end();
          return;
        }
        return backend(req, res, false);
      }
      if (req.url.startsWith("/rest/v1/")) return backend(req, res, false);
      relay(req, res, 3000, req.url, req.headers);
    })
    .listen(Number(PORT || 80), "0.0.0.0");
