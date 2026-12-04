/** Decorative staircase along the bottom of the auth screens. */
export function AuthHorizon() {
  const steps =
    "M0 284H160V262H320V240H480V216H640V188H800V152H960V110H1120V62H1280";
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-44 sm:h-80"
    >
      <svg
        viewBox="0 0 1280 320"
        preserveAspectRatio="none"
        className="size-full"
      >
        <path d={`${steps}V320H0Z`} className="fill-primary/[0.07]" />
        <path
          d={steps}
          fill="none"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
          className="stroke-primary/45"
        />
        <path
          d="M0 320V306H320V288H640V262H960V222H1280V320Z"
          className="fill-primary/[0.09]"
        />
      </svg>
      <span className="absolute right-[6%] top-[19.4%] size-3 -translate-y-1/2 rounded-full bg-success ring-[7px] ring-success/15" />
    </div>
  );
}
