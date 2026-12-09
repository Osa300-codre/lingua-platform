import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerConfig } from "./server-config";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const privateAuthResponse = () => {
    if (request.nextUrl.pathname.startsWith("/auth/")) {
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("Netlify-CDN-Cache-Control", "no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    }
    return response;
  };
  // The callback writes the new session itself. Refreshing the previous account
  // here could compete with its Set-Cookie headers when switching accounts.
  if (request.nextUrl.pathname === "/auth/callback") return privateAuthResponse();
  const { url, publishableKey } = getSupabaseServerConfig();

  const supabase = createServerClient(
    url,
    publishableKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  await supabase.auth.getUser();

  return privateAuthResponse();
}
