// Connect the web app to a token workspace (for jobs started from Python, the CLI or 3D Slicer),
// or go back to the public demo workspace. The token is kept in an httpOnly cookie.
import type { NextRequest } from "next/server";

const API = process.env.MRIONE_API_URL ?? "http://127.0.0.1:8300";
const WEB_TOKEN = process.env.MRIONE_WEB_TOKEN ?? "dev-web-token";
const SECURE = process.env.MRIONE_COOKIE_SECURE === "1";

export const dynamic = "force-dynamic";

async function workspaceFor(token: string): Promise<string | null> {
  try {
    const r = await fetch(`${API}/v1/capabilities`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    return (await r.json()).workspace ?? null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const token = req.cookies.get("mrione_token")?.value;
  const ws = await workspaceFor(token || WEB_TOKEN);
  return Response.json({ workspace: ws, connected: Boolean(token) && ws !== null, online: ws !== null });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const token = String(body.token ?? "").trim();
  if (!token) return Response.json({ code: "validation_error", message: "Paste a workspace token." }, { status: 422 });
  const ws = await workspaceFor(token);
  if (!ws) return Response.json({ code: "unauthorized", message: "That token is not valid for this service." }, { status: 401 });
  const res = Response.json({ workspace: ws, connected: true, online: true });
  res.headers.append(
    "set-cookie",
    `mrione_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 14}${SECURE ? "; Secure" : ""}`,
  );
  return res;
}

export async function DELETE() {
  const res = Response.json({ workspace: "public", connected: false, online: true });
  res.headers.append("set-cookie", `mrione_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${SECURE ? "; Secure" : ""}`);
  return res;
}
