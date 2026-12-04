/**
 * Visible text of a printed header link. The readable host+path form of the URL
 * — "github.com/someone" reads better than "https://github.com/someone/" and
 * still parses cleanly for an ATS — prefixed by the label when there is one.
 * The anchor's href stays the raw URL; this only shapes what is printed.
 */
export function printLinkText(href: string, label?: string): string {
  let readable = href;
  try {
    const u = new URL(href);
    readable = `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    // Not an absolute URL — print it as typed.
  }
  return label ? `${label}: ${readable}` : readable;
}
