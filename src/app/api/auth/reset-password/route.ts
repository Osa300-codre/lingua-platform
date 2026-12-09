import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerConfig } from "@/lib/supabase/server-config";
import { getPublicSiteUrl } from "@/lib/site-url";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Invalid email." }, { status: 400 });
  let siteUrl: string;
  try { siteUrl = getPublicSiteUrl(); } catch { return NextResponse.json({ error: "Site URL is not configured." }, { status: 503 }); }
  const response = NextResponse.json({ ok: true });
  const { url, publishableKey } = getSupabaseServerConfig();
  const supabase = createServerClient(url, publishableKey, { cookies: {
    getAll: () => request.cookies.getAll(),
    setAll(cookiesToSet, headers) {
      cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
    },
  } });
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: new URL("/auth/callback", siteUrl).toString() });
  if (error) return NextResponse.json({ error: "Unable to request reset." }, { status: 400 });
  return response;
}
