import Link from "next/link";
import { brand } from "@/lib/brand";
import { BrandMark } from "@/components/brand/BrandMark";
import { ClimbLine } from "@/components/marketing/ClimbLine";
import { PrepProgressCard } from "@/components/features/PrepProgressCard";
import { JourneyChart } from "@/components/progress/JourneyChart";
import { WeekBars } from "@/components/progress/WeekBars";
import { Button } from "@/components/ui/button";
import { buildJourney } from "@/lib/progress/journey";
import { computeShareStats } from "@/lib/prep/share";
import { NEETCODE_150 } from "@/lib/prep/neetcode150";

const REPO_URL = "https://github.com/yingshiye/InternshipTracker";

/** Fictional numbers, labelled as an example wherever they are shown. */
const EXAMPLE_JOURNEY = buildJourney([
  { current_status: "applied", reached_oa: false, reached_interview: false, count: 24 },
  { current_status: "rejected", reached_oa: false, reached_interview: false, count: 7 },
  { current_status: "rejected", reached_oa: true, reached_interview: false, count: 3 },
  { current_status: "oa", reached_oa: true, reached_interview: false, count: 1 },
  { current_status: "rejected", reached_oa: true, reached_interview: true, count: 1 },
  { current_status: "offer", reached_oa: true, reached_interview: true, count: 2 },
  { current_status: "rejected", reached_oa: false, reached_interview: true, count: 1 },
  { current_status: "interview", reached_oa: false, reached_interview: true, count: 1 },
]);

const EXAMPLE_PREP = computeShareStats(
  NEETCODE_150.flatMap((c) => c.problems).slice(0, 46).map((p) => p.id),
);

const STAGES = [
  { count: 24, fill: "bg-info" },
  { count: 7, fill: "bg-primary" },
  { count: 5, fill: "bg-warning" },
  { count: 2, fill: "bg-success" },
];

const DIFFICULTIES = [
  { level: "Easy", fill: "bg-success" },
  { level: "Medium", fill: "bg-warning" },
  { level: "Hard", fill: "bg-danger" },
] as const;

function SectionHeading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mb-8 text-center">
      <h2 className="text-balance text-3xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 text-balance text-muted-foreground">{detail}</p>
    </div>
  );
}

function ToolCard({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      </div>
      <div className="mt-auto" aria-hidden="true">{children}</div>
    </li>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-card text-foreground antialiased dark:bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 rounded-md">
          <span className="flex size-7 items-center justify-center rounded-md bg-foreground text-background">
            <BrandMark className="size-[18px]" />
          </span>
          <span className="font-semibold tracking-tight">{brand.productName}</span>
        </Link>
        <nav aria-label="Site" className="hidden gap-7 text-sm text-muted-foreground md:flex">
          <a href="#journey" className="hover:text-foreground">Your journey</a>
          <a href="#tools" className="hover:text-foreground">Tools</a>
          <a href="#share" className="hover:text-foreground">Share</a>
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/login" className="rounded-sm text-sm text-muted-foreground hover:text-foreground">Log in</Link>
          <Button asChild size="lg"><Link href="/signup">Sign up</Link></Button>
        </div>
      </header>

      <main>
        <section className="mx-auto flex max-w-5xl flex-col items-center gap-5 px-4 pt-12 text-center sm:px-6 sm:pt-16">
          <h1 className="text-balance text-4xl font-bold leading-[1.05] tracking-[-0.035em] sm:text-6xl">
            Not there yet.
            <br />
            Closer every week.
          </h1>
          <p className="max-w-xl text-balance text-base text-muted-foreground sm:text-lg">
            {brand.productName} keeps track of every application, practice problem and resume, so
            you can see how far you have come on the way to an offer.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild className="h-11 rounded-xl px-5 font-semibold">
              <Link href="/signup">Start tracking, free</Link>
            </Button>
            <Button asChild variant="outline" className="h-11 rounded-xl border-input px-5 font-semibold">
              <a href="#journey">See an example</a>
            </Button>
          </div>
          <ClimbLine />
        </section>

        <section id="journey" className="mt-10 scroll-mt-4 border-y border-border bg-background px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-5xl">
            <SectionHeading title="See your whole search in one picture" detail="Where every application went, from applied to offer." />
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
              <JourneyChart journey={EXAMPLE_JOURNEY} />
              <p className="mt-2 text-right text-xs text-muted-foreground">Example data</p>
            </div>
          </div>
        </section>

        <section id="tools" className="mx-auto max-w-5xl scroll-mt-4 px-4 py-20 sm:px-6">
          <SectionHeading title="Small steps you can see" detail="Each tool shows your progress at a glance." />
          <ul className="grid gap-4 md:grid-cols-3">
            <ToolCard title="Track applications" detail="Stages and what is coming next.">
              <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                {STAGES.map((s) => <span key={s.fill} className={s.fill} style={{ flex: s.count }} />)}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">24 applied, 7 assessments, 5 interviews, 2 offers</p>
            </ToolCard>
            <ToolCard title="Practice for assessments" detail="NeetCode 150, grouped by pattern.">
              <div className="flex flex-col gap-2">
                {DIFFICULTIES.map(({ level, fill }) => {
                  const { solved, total } = EXAMPLE_PREP.byDifficulty[level];
                  return (
                    <div key={level} className="grid grid-cols-[56px_1fr_44px] items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{level}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <span className={`block h-full ${fill}`} style={{ width: `${(solved / total) * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums">{solved}/{total}</span>
                    </div>
                  );
                })}
              </div>
            </ToolCard>
            <ToolCard title="Keep up your pace" detail="Applications sent each week.">
              <WeekBars values={[1, 3, 2, 4, 5, 4, 7, 8]} className="h-20" label="Example applications" />
            </ToolCard>
          </ul>
        </section>

        <section id="share" className="mx-auto max-w-5xl scroll-mt-4 px-4 pb-20 sm:px-6">
          <div className="flex flex-col gap-8 rounded-3xl bg-accent p-6 sm:p-10 md:flex-row md:items-center">
            <div className="flex-1">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Share the climb</h2>
              <p className="mt-2 text-accent-foreground">
                Send a friend or mentor a link to your progress. You choose what it shows, and it
                shows counts only, never company names.
              </p>
            </div>
            <div className="w-full md:w-80">
              <PrepProgressCard displayName="Alex" stats={EXAMPLE_PREP} solvedLast7d={6} />
              <p className="mt-2 text-right text-xs text-accent-foreground">Example data</p>
            </div>
          </div>
        </section>

        <section className="flex flex-col items-center gap-5 px-4 pb-20 text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-tight">Take the next step today.</h2>
          <Button asChild className="h-11 rounded-xl px-5 font-semibold">
            <Link href="/signup">Create a free account</Link>
          </Button>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <span>Built by Yingshi Ye</span>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-sm hover:text-foreground">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
