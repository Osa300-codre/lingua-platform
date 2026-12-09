export function getPublicSiteUrl() {
  const candidates = [process.env.SITE_URL, process.env.URL, process.env.NEXT_PUBLIC_SITE_URL];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (process.env.NODE_ENV === "production" && (local || url.protocol !== "https:")) continue;
      return url.origin;
    } catch { /* Try the next configured address. */ }
  }
  throw new Error("Configure SITE_URL with the public HTTPS address of this site.");
}
