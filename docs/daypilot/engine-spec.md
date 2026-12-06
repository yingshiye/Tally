# DayPilot scheduling engine spec (phase 2)

Where it goes: `src/lib/planner/engine/`. This is a design spec to hand to Claude Code. It was written after studying the ideas in two open-source schedulers (taskcheck and Fluxure). Both are AGPL, so implement everything from scratch from this spec; do not copy their code.

## 0. Principles

1. Pure and deterministic. The engine is a function from input to output. No database, no clock, no randomness. `now` is always passed in. Same input gives identical output, even if the input arrays are shuffled.
2. The engine proposes, it never writes. Output is a list of operations plus reasons. A person confirms; applying them is a separate, logged step.
3. Hard constraints are never traded for score. Preferences are scored.
4. When something doesn't fit, say so with a reason code and a concrete suggestion. Never silently bump priorities or silently drop work.
5. Reason codes, not prose. The UI (or later an LLM) turns codes into sentences.
6. Predictable beats optimal. A greedy algorithm with a clear order is the goal, not the best possible schedule.

## 1. Types (sketch)

```ts
type Interval = { start: Date; end: Date }            // half-open [start, end)
type Importance = 1 | 2 | 3

interface PlannerTask {
  id: string; title: string; projectKind: ProjectKind
  importance: Importance
  estimateMin: number | null
  dueAt: Date | null
  earliestStart: Date | null
  firstStep: string | null
  dependsOn: string[]                    // task ids
  doneMin: number                        // minutes already completed
  deferCount: number                     // derived from planner_changes
  pinnedTop3Date: string | null          // local date YYYY-MM-DD
  preferredWindow?: WindowKey            // overrides the project-kind default
}

interface ExistingBlock extends Interval {
  id: string; taskId: string | null; kind: 'task' | 'starter' | 'break'
  locked: boolean; status: 'planned' | 'done' | 'skipped'
}

interface Prefs {
  timezone: string
  workStart: string; workEnd: string     // 'HH:MM'
  bufferMin: number; starterMin: number
  deepMin: number; deepMax: number       // 60 and 90
  topN: number                           // 3
  stickyHours: number                    // 2
  windows: Record<ProjectKind, { preferred: [string, string]; allowed: [string, string] }>
}

interface GoalSpec { key: string; target: number; doneToday: number
  durationMin: number; durationMax: number; window: WindowKey; daysOfWeek: number[] }

interface ScheduleInput {
  now: Date; horizonDays: number
  tasks: PlannerTask[]; events: Interval[]; blocks: ExistingBlock[]
  goals: GoalSpec[]; prefs: Prefs
  mode: 'full' | 'from_now'
}

interface ScheduleOutput {
  ops: Op[]                              // create | move | resize | delete, each with an inverse
  top3: { taskId: string; reasons: ReasonCode[] }[]
  secondary: string[]
  warnings: Warning[]                    // code + subject + data, never prose
  unschedulable: { taskId: string; reason: ReasonCode }[]
  suggestions: Suggestion[]              // concrete options the user can pick
  capacity: { day: string; freeMin: number; plannedMin: number; overloaded: boolean }[]
  quality: QualityReport
}
```

Reason and warning codes: `deadline_at_risk`, `overdue`, `overloaded_day`, `needs_estimate`, `needs_first_step`, `no_slot`, `dependency_cycle`, `deferred_escalation`, `goal_quota`, `hard_deadline`, `user_pinned`.

## 2. Preprocessing

1. Normalize. Drop done/dropped tasks. Detect dependency cycles (DFS); cyclic tasks go to `unschedulable` with `dependency_cycle` and everything else still schedules.
2. Estimate. `estimateMin === null` is treated as 30 minutes and emits `needs_estimate`.
3. Remaining work = estimate minus doneMin.
4. Big-task rule. If estimate is over 120 minutes and `firstStep` is empty: schedule only one starter block named "Plan the first step" (`starterMin`), emit `needs_first_step`, and make the task ineligible for Top 3. When a first step exists, schedule a starter for that first step, then chunks.
5. Chunking. Split remaining work into chunks of `deepMin` to `deepMax`: `n = ceil(remaining / deepMax)`, balance the sizes, and merge a final chunk smaller than `deepMin` into its neighbor. Chunk i depends on chunk i-1.
6. Goals become items. For each day in the horizon that matches `daysOfWeek`, create a goal item with the remaining target; skip it if the target is already met. Goal items are Tier 1.
7. Existing blocks. Locked, in-progress (`start <= now < end`), and done blocks are fixed. In `from_now` mode, everything that started before `now` is fixed too.

## 3. Priority tiers and score

Tier (lower is more urgent):
- Tier 0: overdue, or due within 24 hours, or pinned by the user for today.
- Tier 1: daily goal quota items.
- Tier 2: everything else.

Within a tier, score (0 to 1), evaluated as of the simulated day `d`. These are starting values to tune after real use:

```
score = 0.40 * urgency(d) + 0.30 * importanceNorm + 0.20 * risk + 0.10 * carry
urgency(d)    = no due date: 0.1; overdue: 1.0; else linear ramp from 0.1 (14+ days out) to 1.0 (due that day)
importanceNorm = (importance - 1) / 2
risk          = min(1, remainingMin / availableMinBeforeDue)   // 1 or more means tight
carry         = 0.5 if the task already has progress, plus min(0.5, 0.25 * deferCount) when importance is at least 2
```

Sort key: `(tier, -score, dueAt asc, id)`. The id is the final tie-breaker so ordering is stable.

## 4. Stage A: day-level capacity planning

For each day `d` from today through the horizon:
1. `capacity(d)` = total free minutes from `computeFreeSlots` (work window minus events minus fixed blocks minus buffers). Today starts at `now`.
2. Loop: recompute scores as of `d`; take the first eligible item (dependencies satisfied, `earliestStart <= d`); allocate one chunk to day `d`; reduce capacity; repeat until capacity is gone or nothing is eligible. Allocating one chunk at a time lets tasks interleave instead of one task taking the whole day.
3. After all days: any item whose last chunk lands after its due date, or that has unallocated work, is `deadline_at_risk`.

Overload handling (replaces silent priority bumping):
- If a day's planned minutes exceed its capacity, emit `overloaded_day`.
- For each at-risk item, run one what-if retry: force it into Tier 0 and re-simulate. Report exactly which items got displaced.
- Return `suggestions`, never decisions: postpone item X, shrink item Y to N minutes, extend the due date of Z, or drop W. Order them by lowest score first so the cheapest sacrifices appear first.
- At most one automatic retry per at-risk item. If it still doesn't fit, say so.

## 5. Stage B: slot placement (today and tomorrow)

Order of placement: fixed items first; then by `(tier, importance-3-and-deferred first, -score, dueAt, id)`. Placing important-but-avoided work first gives it the best slots.

Candidate generation for each chunk:
- A 15-minute grid inside the allowed window and the work window. Also add candidates aligned to the end of each free slot and the end of the allowed window, so tight windows aren't missed by grid rounding.
- Hard filters: no overlap with events or fixed blocks (each expanded by `bufferMin`); starts after the previous chunk ends; dependencies done earlier; before the due date.

Slot score (0 to 100, starting values):

| Factor | Points | Idea |
|---|---|---|
| Preferred window fit | 40 | 1.0 inside the preferred window; otherwise Gaussian decay by distance from it (sigma 90 min) |
| Spacing | 20 | Gap to the nearest neighbor divided by 2 x bufferMin, capped at 1 |
| Chunk rhythm | 15 | A chunk after its predecessor scores best with a gap of one buffer to 4 hours; no back-to-back deep chunks |
| Earliness | 15 | Higher for urgent items (earlier is better); starter blocks double this weight |
| Context grouping | 10 | Bonus for being adjacent to a block from the same project |

Round the score to 2 decimals and break ties by earlier start, then id.

Fallback ladder when no candidate exists:
1. Shrink the chunk to `deepMin`.
2. If importance is 3 and due within 48 hours, widen from the preferred to the allowed window (this is how "SOP prefers evening" bends when a deadline is close).
3. Otherwise `unschedulable` with `no_slot` and a suggestion.

Preferred versus allowed windows: the preferred window scores, the allowed window filters. SOP: preferred 19:00 to 22:00, allowed 09:00 to 22:00. Job applications: preferred 10:00 to 17:00, allowed 09:00 to 21:00.

## 6. Top 3 selection (after placement)

Candidates: items placed or due today that aren't blocked by `needs_first_step`. Fill in this order until `topN` is reached:
1. Pinned by the user for today (`user_pinned`).
2. Hard deadline within 48 hours (`hard_deadline`).
3. Importance 3 with `deferCount >= 2` (`deferred_escalation`).
4. Unmet daily goal quotas (`goal_quota`).
5. Highest score.

Everything else is `secondary`. Each Top 3 entry carries its reason codes so the UI can show why it's there.

## 7. Replanning and stability

- `mode: 'full'` runs in the morning and plans the whole horizon. `mode: 'from_now'` is the "my day changed" button: it keeps everything before `now`, keeps in-progress blocks, keeps locked blocks, and recomputes only the future.
- Sticky rule: a block starting within `stickyHours` is not moved unless it now conflicts with a new event or the user asks.
- Output is a diff against existing blocks: `create`, `move`, `resize`, `delete`, each with a reason code and an inverse op. The UI shows the diff, I confirm, applying writes `planner_changes`, and undo applies the inverses.
- Example the engine must handle: "I need an extra hour for my assignment tonight. Move SOP to tomorrow evening, but don't change the recommendation letter follow-up." Add a manual event tonight, mark the letter follow-up block locked, run `from_now`. Result: SOP moves, the follow-up doesn't.

## 8. Quality report (for tests, and later for a weekly review)

Return counts: hard-constraint violations (must be 0), unscheduled items, items at risk, priority inversions (a lower tier placed before a higher tier in the same day), share of Tier 0 and Tier 1 items placed inside their preferred window, and total idle gaps over 90 minutes.

## 9. Test scenarios (write these first, as fixtures)

1. Empty day: no ops, no warnings.
2. Morning lecture; a 90-minute SOP chunk lands in the evening preferred window.
3. Applications goal (target 5) lands in the daytime window; it's skipped once the target is met.
4. Due tomorrow, 3 hours of work, 2 hours free tomorrow: part is placed today. If truly impossible, `deadline_at_risk` plus suggestions and nothing silently reprioritized.
5. Four-hour task with no first step: only a 15-minute "Plan the first step" starter is scheduled, `needs_first_step` is emitted, and it's absent from Top 3.
6. Same task after a first step is set: starter plus chunks of 60 to 90 minutes.
7. Chunk 1 never lands before chunk 0; a task never lands before its dependency.
8. Adjacent events with a 10-minute buffer: nothing is placed inside the buffer.
9. `from_now`: an in-progress block never moves.
10. A block starting in under 2 hours stays put unless it conflicts.
11. Property test over seeded random inputs: no output block ever overlaps an event or another block, and every block is inside the allowed window.
12. DST: 2026-03-08 has one fewer hour of capacity; 2026-11-01 has one more; block times stay correct in local time.
13. Importance 3, `deferCount` 2, low urgency: still in Top 3 with `deferred_escalation`.
14. A day with 9 hours of work and 4.5 hours free: `overloaded_day` plus suggestions ordered cheapest first.
15. A dependency cycle: `dependency_cycle` for those tasks, everything else schedules normally.
16. Determinism: same input twice gives deep-equal output; shuffled input arrays give the same output.
17. Null estimate: treated as 30 minutes plus `needs_estimate`.
18. The "extra hour for my assignment" replan example from section 7, including undo restoring the original blocks.

## 10. File layout

```
src/lib/planner/engine/
  types.ts  reasons.ts  chunk.ts  priority.ts
  capacity.ts          // stage A
  placement.ts         // stage B
  top3.ts  replan.ts  quality.ts
  __tests__/*.test.ts
  __fixtures__/*.json
```

## 11. Suggested build order for Claude Code

1. types, reason codes, fixtures, and all 18 tests written first (they fail).
2. `chunk.ts` and `priority.ts`, then make their tests pass.
3. `capacity.ts` (stage A), then its tests.
4. `placement.ts` (stage B), then its tests.
5. `top3.ts`, `quality.ts`.
6. `replan.ts` and the diff/inverse ops.
7. Only then wire it to the UI behind a "Plan my day" button that shows the diff for confirmation.

After each step, run the tests and give me a plain-English explanation of what the code does.

## 12. Parameters to tune after two weeks of real use

Score weights (section 3 and 5), the 14-day urgency ramp, the 2-hour sticky window, the 120-minute big-task threshold, deepMin/deepMax, the Gaussian sigma, and the default estimate of 30 minutes.

## 13. Out of scope for this spec

LLM calls, calendar sync, widgets, recurring routines, notifications.
