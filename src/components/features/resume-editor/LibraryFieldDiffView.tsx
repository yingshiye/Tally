import { describeDetailChanges, type LibraryFieldDiff } from "@/lib/resume/compare";

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  subtitle: "Subtitle",
  organization: "Organization",
  location: "Location",
  start_date: "Start date",
  end_date: "End date",
  education_data: "Education details",
  skills_data: "Skills",
};

export function LibraryFieldDiffView({ diff }: { diff: LibraryFieldDiff }) {
  const label = FIELD_LABELS[diff.field] ?? diff.field;

  if (diff.field !== "education_data" && diff.field !== "skills_data") {
    return (
      <>
        <span className="font-medium">{label}</span>: <span className="text-muted-foreground line-through">{String(diff.entryValue ?? "—")}</span> → <span>{String(diff.blockValue ?? "—")}</span>
      </>
    );
  }

  const changes = describeDetailChanges(diff.field, diff.entryValue, diff.blockValue);
  return (
    <>
      <span className="font-medium">{label}</span>
      {changes.length === 0 && <span className="block text-xs text-muted-foreground">No visible difference</span>}
      {changes.map((c, i) => (
        <span key={i} className="mt-2 flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            {c.label}
            {c.note && ` · ${c.note}`}
          </span>
          {c.removed.map((item, j) => (
            <ChangedItem key={`r${j}`} sign="−" meaning="Only on this resume" className="bg-danger-bg text-danger-text line-through">
              {item}
            </ChangedItem>
          ))}
          {c.added.map((item, j) => (
            <ChangedItem key={`a${j}`} sign="+" meaning="From the library" className="bg-success-bg text-success-text">
              {item}
            </ChangedItem>
          ))}
        </span>
      ))}
    </>
  );
}

function ChangedItem({ sign, meaning, className, children }: { sign: string; meaning: string; className: string; children: React.ReactNode }) {
  return (
    <span className={`flex gap-2 rounded-sm px-2 py-0.5 ${className}`}>
      <span aria-hidden="true" className="w-3 shrink-0 font-medium">{sign}</span>
      <span className="sr-only">{meaning}: </span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </span>
  );
}
