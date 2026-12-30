import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

export const SESSION_COOKIE_NAME = "resonare_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days (7776000s)

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function deriveSigningKey(password: string): Buffer {
  const extraSecret = process.env.SESSION_SECRET ?? "resonare-v1-session-key";
  return createHmac("sha256", extraSecret).update(password, "utf8").digest();
}

export function verifyPassword(candidate: string, expected: string): boolean {
  const a = sha256(candidate);
  const b = sha256(expected);
  return timingSafeEqual(a, b);
}

export function createSessionToken(password: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = Buffer.from(JSON.stringify({ v: 1, exp }), "utf8").toString("base64url");
  const sig = createHmac("sha256", deriveSigningKey(password))
    .update(payload, "utf8")
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  password: string,
  nowMs = Date.now(),
): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = createHmac("sha256", deriveSigningKey(password))
    .update(payload, "utf8")
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      v?: number;
      exp?: number;
    };
    if (decoded.v !== 1 || typeof decoded.exp !== "number") return false;
    return decoded.exp > Math.floor(nowMs / 1000);
  } catch {
    return false;
  }
}

export function isRequestSecure(c: Context): boolean {
  const forwardedProto = c.req.header("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context, password: string): void {
  const token = createSessionToken(password);
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isRequestSecure(c),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: isRequestSecure(c),
  });
}

export function isAuthenticated(c: Context, appPassword: string | null): boolean {
  if (!appPassword) return true;
  const authHeader = c.req.header("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && verifyPassword(token, appPassword)) {
      return true;
    }
  }
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  return verifySessionToken(cookie, appPassword);
}

function isPublicReadPath(method: string, reqPath: string): boolean {
  if (method === "POST" && /^\/api\/books\/[^/]+\/comments$/.test(reqPath)) return true;
  if (method === "POST" && /^\/api\/book-comments\/[^/]+\/replies$/.test(reqPath)) return true;
  if (method === "PATCH" && /^\/api\/book-comments\/[^/]+$/.test(reqPath)) return true;
  if (method !== "GET" && method !== "HEAD") return false;
  if (reqPath === "/api/health" || reqPath === "/api/flags") return true;
  if (reqPath.startsWith("/api/public/")) return true;
  if (reqPath === "/api/series" || /^\/api\/series\/[^/]+$/.test(reqPath)) return true;
  if (reqPath === "/api/comments") return true;
  if (reqPath === "/api/books") return true;
  if (/^\/api\/books\/[^/]+(\/(characters|read|comments))?$/.test(reqPath)) return true;
  if (/^\/api\/chapters\/[^/]+$/.test(reqPath)) return true;
  if (/^\/api\/chapter-scenes\/[^/]+\/(audio|image)\/[^/]+$/.test(reqPath)) return true;
  return false;
}

export function createAuthMiddleware(appPassword: string | null): MiddlewareHandler {
  return async (c, next) => {
    if (!appPassword) {
      await next();
      return;
    }
    const reqPath = c.req.path;
    if (
      reqPath.startsWith("/api/auth/") ||
      isPublicReadPath(c.req.method, reqPath)
    ) {
      await next();
      return;
    }
    if (!isAuthenticated(c, appPassword)) {
      return c.json({ error: "Authentication required." }, 401);
    }
    await next();
  };
}
