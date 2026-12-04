import { cn } from "@/lib/utils";

/** Eight weeks, oldest first; the current week is drawn strongest. */
export function WeekBars({
  values,
  tone = "primary",
  className = "h-32",
  label,
}: {
  values: number[];
  tone?: "primary" | "success";
  className?: string;
  label: string;
}) {
  const max = Math.max(1, ...values);
  return (
    <div role="img" aria-label={`${label} per week, oldest first: ${values.join(", ")}`} className={cn("flex items-end gap-1.5", className)}>
      {values.map((value, i) => (
        <span
          key={i}
          title={`${value}`}
          className={cn(
            "flex-1 rounded-t",
            tone === "primary"
              ? i === values.length - 1 ? "bg-primary" : "bg-primary/25"
              : i === values.length - 1 ? "bg-success" : "bg-success/30",
          )}
          style={{ height: value === 0 ? 2 : `${Math.max(8, (value / max) * 100)}%` }}
        />
      ))}
    </div>
  );
}
