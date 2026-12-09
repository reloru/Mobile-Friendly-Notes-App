export const SESSION_COOKIE = "sid";
/** Browsers cap cookie lifetime at 400 days. */
export const SESSION_TTL_SECONDS = 400 * 24 * 60 * 60;
/** Reissue the cookie once less than this much lifetime is left. */
const REFRESH_BELOW_SECONDS = 300 * 24 * 60 * 60;
export const MIN_PASSWORD_LENGTH = 12;

const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Compares two strings in time independent of where they differ. */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= (va[i] ?? 0) ^ (vb[i] ?? 0);
  return diff === 0;
}

/**
 * Session tokens are `v1.<expiry seconds>.<HMAC>` keyed with the app password,
 * so changing the password signs everyone out.
 */
export async function createSessionToken(password: string, nowSeconds: number): Promise<string> {
  const payload = `v1.${nowSeconds + SESSION_TTL_SECONDS}`;
  return `${payload}.${await hmac(password, payload)}`;
}

export type SessionCheck = { valid: false } | { valid: true; refresh: boolean };

export async function verifySessionToken(
  password: string,
  token: string,
  nowSeconds: number,
): Promise<SessionCheck> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { valid: false };
  const expiry = Number(parts[1]);
  if (!Number.isSafeInteger(expiry) || expiry <= nowSeconds) return { valid: false };
  const expected = await hmac(password, `v1.${expiry}`);
  if (!(await constantTimeEqual(expected, parts[2] ?? ""))) return { valid: false };
  return { valid: true, refresh: expiry - nowSeconds < REFRESH_BELOW_SECONDS };
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
