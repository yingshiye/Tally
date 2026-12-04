import {
  CHART_WIDTH,
  JOURNEY_LABELS,
  NODE_WIDTH,
  layoutJourney,
  type Journey,
  type JourneyNode,
} from "@/lib/progress/journey";

const FILL: Record<JourneyNode, string> = {
  applied: "fill-primary",
  noReply: "fill-subtle-foreground",
  assessment: "fill-info",
  interview: "fill-warning",
  rejected: "fill-danger",
  waiting: "fill-subtle-foreground",
  offer: "fill-success",
};

const BAR: Record<JourneyNode, string> = {
  applied: "bg-primary",
  noReply: "bg-subtle-foreground",
  assessment: "bg-info",
  interview: "bg-warning",
  rejected: "bg-danger",
  waiting: "bg-subtle-foreground",
  offer: "bg-success",
};

/** Where every application went. A ribbon chart when wide, bars on phones. */
export function JourneyChart({ journey }: { journey: Journey }) {
  const total = journey.nodes.applied;
  if (total === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">No applications sent yet.</p>;
  }
  const { nodes, links, height } = layoutJourney(journey);
  const summary = nodes.map((n) => `${n.value} ${JOURNEY_LABELS[n.id]}`).join(", ");

  return (
    <>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${height}`}
        className="hidden w-full sm:block"
        role="img"
        aria-label={`Application journey: ${summary}`}
      >
        {links.map((link) => (
          <path
            key={`${link.from}-${link.to}`}
            d={link.path}
            className={FILL[link.to]}
            fillOpacity={link.to === "noReply" || link.to === "waiting" ? 0.2 : 0.32}
          />
        ))}
        {nodes.map((node) => {
          const first = node.id === "applied";
          const x = first ? node.x - 10 : node.x + NODE_WIDTH + 10;
          const y = node.y + node.height / 2;
          return (
            <g key={node.id}>
              <rect x={node.x} y={node.y} width={NODE_WIDTH} height={node.height} rx="2" className={FILL[node.id]} />
              <g textAnchor={first ? "end" : "start"} paintOrder="stroke" strokeWidth="4" className="stroke-card">
                <text x={x} y={y - 3} fontSize="14" className="fill-muted-foreground">{JOURNEY_LABELS[node.id]}</text>
                <text x={x} y={y + 16} fontSize="18" fontWeight="600" className="fill-foreground">{node.value}</text>
              </g>
            </g>
          );
        })}
      </svg>
      <ul className="flex flex-col gap-2.5 sm:hidden">
        {nodes.map((node) => (
          <li key={node.id} className="grid grid-cols-[92px_1fr_32px] items-center gap-3 text-sm">
            <span className="text-muted-foreground">{JOURNEY_LABELS[node.id]}</span>
            <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span className={`block h-full rounded-full ${BAR[node.id]}`} style={{ width: `${(node.value / total) * 100}%` }} />
            </span>
            <span className="text-right font-semibold tabular-nums">{node.value}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
