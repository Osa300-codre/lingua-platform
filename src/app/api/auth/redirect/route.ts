import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerConfig } from "@/lib/supabase/server-config";

export async function GET(request: NextRequest) {
  // Keep redirects on the browser's origin: behind a reverse proxy the
  // internal request URL can be http://localhost:3000.
  const response = new NextResponse(null, { status: 307, headers: { Location: "/", "Cache-Control": "private, no-store" } });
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

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return response;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return response;
  }

  response.headers.set(
    "Location",
    profile.role === "teacher" || profile.role === "admin" ? "/teacher" : "/student",
  );
  return response;
}
