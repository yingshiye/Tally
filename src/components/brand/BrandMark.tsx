/**
 * The product mark: steps climbing toward an arrow-like last stride. The
 * steps use currentColor so the mark sits on any tile; the last stride keeps
 * the accent blue.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path stroke="currentColor" d="M4 19h5v-5h5V9" />
      <path stroke="#5b9bf0" d="M14 9h6V4" />
    </svg>
  );
}
