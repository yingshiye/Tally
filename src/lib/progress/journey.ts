/** Turns grouped application counts into the flows of the journey chart. */

export type JourneyRow = {
  current_status: "applied" | "oa" | "interview" | "offer" | "rejected" | "wishlist";
  reached_oa: boolean;
  reached_interview: boolean;
  count: number;
};

export type JourneyNode =
  | "applied"
  | "noReply"
  | "assessment"
  | "interview"
  | "rejected"
  | "waiting"
  | "offer";

export type JourneyLink = { from: JourneyNode; to: JourneyNode; value: number };

export type Journey = {
  links: JourneyLink[];
  nodes: Record<JourneyNode, number>;
};

export const JOURNEY_LABELS: Record<JourneyNode, string> = {
  applied: "Applied",
  noReply: "No reply yet",
  assessment: "Assessment",
  interview: "Interview",
  rejected: "Rejected",
  waiting: "Waiting",
  offer: "Offer",
};

const ORDER: JourneyNode[] = ["applied", "noReply", "assessment", "interview", "rejected", "waiting", "offer"];

/** The stages one application passed through, ending where it stands now. */
function pathOf(row: JourneyRow): JourneyNode[] {
  const path: JourneyNode[] = ["applied"];
  if (row.reached_oa) path.push("assessment");
  if (row.reached_interview) path.push("interview");
  if (row.current_status === "offer") path.push("offer");
  else if (row.current_status === "rejected") path.push("rejected");
  else path.push(path.length === 1 ? "noReply" : "waiting");
  return path;
}

export function buildJourney(rows: readonly JourneyRow[]): Journey {
  const nodes = Object.fromEntries(ORDER.map((n) => [n, 0])) as Record<JourneyNode, number>;
  const flows = new Map<string, JourneyLink>();
  for (const row of rows) {
    if (row.current_status === "wishlist" || row.count <= 0) continue;
    const path = pathOf(row);
    path.forEach((node, i) => {
      nodes[node] += row.count;
      if (i === 0) return;
      const from = path[i - 1];
      const key = `${from}>${node}`;
      const link = flows.get(key) ?? { from, to: node, value: 0 };
      link.value += row.count;
      flows.set(key, link);
    });
  }
  const links = [...flows.values()].sort(
    (a, b) => ORDER.indexOf(a.from) - ORDER.indexOf(b.from) || ORDER.indexOf(a.to) - ORDER.indexOf(b.to),
  );
  return { links, nodes };
}

export type PlacedNode = { id: JourneyNode; value: number; x: number; y: number; height: number };
export type PlacedLink = JourneyLink & { path: string };

export const CHART_WIDTH = 1000;
export const NODE_WIDTH = 12;

const COLUMNS: { x: number; top: number; ids: JourneyNode[] }[] = [
  { x: 150, top: 40, ids: ["applied"] },
  { x: 430, top: 14, ids: ["noReply", "assessment"] },
  { x: 650, top: 290, ids: ["interview"] },
  { x: 860, top: 100, ids: ["rejected", "waiting", "offer"] },
];

/** Positions every non-empty node and draws each flow as a ribbon. */
export function layoutJourney(journey: Journey): { nodes: PlacedNode[]; links: PlacedLink[]; height: number } {
  const unit = 280 / Math.max(1, journey.nodes.applied);
  const placed = new Map<JourneyNode, PlacedNode>();
  for (const column of COLUMNS) {
    let y = column.top;
    for (const id of column.ids) {
      const value = journey.nodes[id];
      if (value === 0) continue;
      const height = Math.max(3, value * unit);
      placed.set(id, { id, value, x: column.x, y, height });
      // Leaves room for the two-line label of the next node.
      y += height + Math.max(30, 52 - height / 2);
    }
  }
  const used = new Map<JourneyNode, number>();
  const received = new Map<JourneyNode, number>();
  const links: PlacedLink[] = journey.links.map((link) => {
    const a = placed.get(link.from)!;
    const b = placed.get(link.to)!;
    const t = link.value * unit;
    const y0 = a.y + (used.get(link.from) ?? 0);
    const y1 = b.y + (received.get(link.to) ?? 0);
    used.set(link.from, (used.get(link.from) ?? 0) + t);
    received.set(link.to, (received.get(link.to) ?? 0) + t);
    const x0 = a.x + NODE_WIDTH;
    const m = (x0 + b.x) / 2;
    return {
      ...link,
      path: `M${x0} ${y0}C${m} ${y0} ${m} ${y1} ${b.x} ${y1}L${b.x} ${y1 + t}C${m} ${y1 + t} ${m} ${y0 + t} ${x0} ${y0 + t}Z`,
    };
  });
  const nodes = [...placed.values()];
  const height = Math.max(360, ...nodes.map((n) => n.y + n.height + 30));
  return { nodes, links, height };
}
