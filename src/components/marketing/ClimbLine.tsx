/** A line rising from the first application toward an offer. Illustration only. */
const POINTS = [[0, 200], [90, 188], [180, 192], [270, 160], [360, 150], [450, 112], [540, 100], [640, 40]];

const MARKS = [
  { at: 1, label: "First application", stroke: "stroke-info" },
  { at: 3, label: "First assessment", stroke: "stroke-primary" },
  { at: 5, label: "First interview", stroke: "stroke-warning" },
];

export function ClimbLine() {
  const line = `M${POINTS.map(([x, y]) => `${x} ${y}`).join(" L")}`;
  const [endX, endY] = POINTS[POINTS.length - 1];
  return (
    <svg
      viewBox="-75 0 775 230"
      className="w-full max-w-4xl"
      role="img"
      aria-label="A line rising from first application through assessment and interview to an offer"
    >
      <path d={`${line} L${endX} 220 L0 220Z`} className="fill-primary/[0.07]" />
      <path d={line} fill="none" strokeWidth="3.5" strokeLinejoin="round" className="stroke-primary" />
      {MARKS.map(({ at, label, stroke }) => {
        const [x, y] = POINTS[at];
        return (
          <g key={label}>
            <circle cx={x} cy={y} r="7" strokeWidth="4" className={`fill-card ${stroke}`} />
            <text x={x} y={y - 18} textAnchor="middle" fontWeight="600" className="fill-foreground text-[20px] sm:text-[13px]">
              {label}
            </text>
          </g>
        );
      })}
      <circle cx={endX} cy={endY} r="9" className="fill-success" />
      <text x={endX} y={endY - 20} textAnchor="middle" fontWeight="600" className="fill-foreground text-[22px] sm:text-sm">
        Offer
      </text>
    </svg>
  );
}
