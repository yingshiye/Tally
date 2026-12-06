// LinkedIn profile URLs. We only store and open the URL you paste; nothing here contacts LinkedIn.

const SLUG = /^[A-Za-z0-9\-_%]{2,100}$/;

/**
 * Normalize a pasted profile URL to `https://www.linkedin.com/in/<slug>`, dropping country
 * subdomains, query strings (tracking) and trailing slashes. Returns null if it isn't a profile URL.
 */
export function normalizeLinkedInUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== "linkedin.com" && !/^[a-z]{2,3}\.linkedin\.com$/.test(host)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || parts[0].toLowerCase() !== "in") return null;
  const slug = parts[1];
  if (!SLUG.test(slug)) return null;
  // Slugs may be percent-encoded (non-Latin names); the decoded form must still be plain text.
  let decoded: string;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    return null;
  }
  if (/[\s<>"'`/\\]/.test(decoded)) return null;
  return `https://www.linkedin.com/in/${slug}`;
}
