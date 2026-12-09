import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerConfig } from "@/lib/supabase/server-config";

export async function POST(request: NextRequest) {
  const { password } = await request.json() as { password?: unknown };
  if (typeof password !== "string" || password.length < 8) {
    return NextResponse.json({ error: "Invalid password." }, { status: 400 });
  }

  let response: NextResponse = NextResponse.json({ ok: true });
  const { url, publishableKey } = getSupabaseServerConfig();
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    response = NextResponse.json({ error: error.message }, { status: 401 });
  }

  return response;
}
