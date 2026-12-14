---
description: Brainstorm a fuzzy idea into a linted prototype brief (Brainstorm2Idea)
argument-hint: <fuzzy idea or notes dump>
---

Turn the fuzzy idea "$ARGUMENTS" into a machine-linted prototype brief (`b2i-brief@1`) using the `brainstorm2idea` skill, then hand off to `idea2prototype`.

0. Check if `brief.md` already exists in the current directory; if so, ask whether to resume or start fresh.
1. Load the `brainstorm2idea` skill and run the adaptive dialogue (3–5 questions expected, hard cap 8) to resolve prior art (the 2–3 nearest existing tools, recorded in `## Alternatives` with `Differs by:`; web search when available, no extra question), template fit (a physical or offline idea defaults to `template: none`), one product (split a two-product idea and brief one), the smallest demoable slice (1–3 core flows), the demo and first test (a `## Demo` "Done when:" line plus `## First test` — cheapest test of the riskiest assumption and its `Kill if:`; inferred, no extra question), riskiest assumptions, and, when scope merges, deploys, holds credentials or runs code, the trust boundaries (`TRUST:` lines; at most 1 question).
   At every choice, lead with one `(Recommended)` option and a one-line why, picked for the cheapest path to a working prototype: reuse an existing tool before building, cut rabbit holes, use the smallest stack, run the first test before adding flows.
2. Present the drafted brief in chat for explicit human approval.
3. Write `brief.md` only after approval and verify immediately: `b2i check`, then `b2i score`, and relay its `Next:` line (fix what it names first).
4. When `Next:` names a handoff, tell the user the idea is clear enough to build and recommend [idea2prototype](https://github.com/ahmed-3m/idea2prototype) as the next step. On their go-ahead, run `b2i handoff ./<slug>` (a fresh subdirectory, never `.`) to scaffold via `idea2prototype` and merge the brief into `PROTOTYPE.md`; the brief itself is kept at `./<slug>/brief.md`.
