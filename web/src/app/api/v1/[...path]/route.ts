// Same-origin proxy to the MRI-one API. The browser never sees a token: requests use the
// visitor's connected workspace token (httpOnly cookie) or, by default, the public web token.
import type { NextRequest } from "next/server";

const API = process.env.MRIONE_API_URL ?? "http://127.0.0.1:8300";
const WEB_TOKEN = process.env.MRIONE_WEB_TOKEN ?? "dev-web-token";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = `${API}/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const token = req.cookies.get("mrione_token")?.value || WEB_TOKEN;
  const headers = new Headers();
  for (const h of ["content-type", "idempotency-key", "accept"]) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("authorization", `Bearer ${token}`);
  headers.set("x-mrione-client", "web");
  const init: RequestInit & { duplex?: "half" } = { method: req.method, headers, redirect: "manual", signal: req.signal };
  if (!["GET", "HEAD"].includes(req.method)) {
    init.body = req.body;
    init.duplex = "half";
  }
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    return Response.json(
      { code: "service_offline", message: "The MRI-one service is not reachable. Try again in a minute.", trace_id: "proxy" },
      { status: 503 },
    );
  }
  const out = new Headers();
  for (const h of ["content-type", "content-disposition", "cache-control", "content-length", "x-accel-buffering"]) {
    const v = r.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(r.body, { status: r.status, headers: out });
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT };
