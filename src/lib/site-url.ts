// Vercel exposes bare hostnames (my-app.vercel.app), while Netlify exposes
// full URLs. Normalise before parsing so either form works.
function withProtocol(candidate: string) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
}

export function getPublicSiteUrl() {
  const candidates = [
    process.env.SITE_URL,
    process.env.URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_URL,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(withProtocol(candidate.trim()));
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (process.env.NODE_ENV === "production" && (local || url.protocol !== "https:")) continue;
      return url.origin;
    } catch { /* Try the next configured address. */ }
  }
  throw new Error("Configure SITE_URL with the public HTTPS address of this site.");
}
