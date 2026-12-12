import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerConfig } from "@/lib/supabase/server-config";

function privateRedirect(path: string, status = 303) {
  // A root-relative Location preserves the public origin behind reverse proxies.
  const response = new NextResponse(null, { status, headers: { Location: path } });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Netlify-CDN-Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}

function isTokenType(type: unknown): type is "invite" | "recovery" {
  return type === "invite" || type === "recovery";
}

async function exchange(request: NextRequest, input: { code: string } | { tokenHash: string; type: "invite" | "recovery"; studentId?: string }) {
  const response = privateRedirect("/auth/set-password");
  const { url, publishableKey } = getSupabaseServerConfig();
  const supabase = createServerClient(url, publishableKey, { cookies: {
    getAll: () => request.cookies.getAll(),
    setAll(cookiesToSet, headers) {
      cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
    },
  } });
  const result = "code" in input
    ? await supabase.auth.exchangeCodeForSession(input.code)
    : await supabase.auth.verifyOtp({ token_hash: input.tokenHash, type: input.type });
  if (result.error || ("studentId" in input && input.studentId && result.data.user?.id !== input.studentId)) {
    return privateRedirect("/?error=link");
  }
  return response;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (code) return exchange(request, { code });
  if (!tokenHash || tokenHash.length > 512 || !isTokenType(type)) return privateRedirect("/?error=link");

  // Link previews, browser prefetches and security scanners may issue GET/HEAD.
  // Do not consume a one-time token until the person explicitly submits the form.
  const confirmation = new URL("/auth/confirm", request.url);
  confirmation.searchParams.set("token_hash", tokenHash);
  confirmation.searchParams.set("type", type);
  const studentId = request.nextUrl.searchParams.get("student_id");
  if (studentId) confirmation.searchParams.set("student_id", studentId);
  return privateRedirect(confirmation.pathname + confirmation.search);
}

export async function POST(request: NextRequest) {
  let form: FormData;
  try { form = await request.formData(); } catch { return privateRedirect("/?error=link"); }
  const tokenHash = form.get("token_hash");
  const type = form.get("type");
  const studentId = form.get("student_id");
  if (typeof tokenHash !== "string" || !tokenHash || tokenHash.length > 512 || !isTokenType(type) || (studentId !== null && typeof studentId !== "string")) {
    return privateRedirect("/?error=link");
  }
  return exchange(request, { tokenHash, type, studentId: studentId || undefined });
}
