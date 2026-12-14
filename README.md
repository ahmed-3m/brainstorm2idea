<div align="center">

<img src="./assets/readme/hero.svg" width="100%" alt="brainstorm2idea — fuzzy idea to linted brief to running prototype; terminal proof shows b2i check PASS 7/7 and b2i score 85/100 Grade B">

<img src="./assets/readme/demo.svg" width="100%" alt="Animated terminal demo: b2i init scaffolds brief.md, fill in the TODOs, b2i check passes 7/7, b2i scores 100/100 Grade A, b2i handoff scaffolds plant-pulse/PROTOTYPE.md">

[![npm version](https://img.shields.io/npm/v/@ahmed-3m/brainstorm2idea)](https://www.npmjs.com/package/@ahmed-3m/brainstorm2idea)
[![CI](https://github.com/ahmed-3m/brainstorm2idea/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmed-3m/brainstorm2idea/actions/workflows/ci.yml)
[![zero dependencies](https://img.shields.io/badge/dependencies-zero-34D399)](package.json)
[![node ≥ 18.17](https://img.shields.io/badge/node-%E2%89%A5%2018.17-9CA3AF)](package.json)
[![MIT license](https://img.shields.io/badge/license-MIT-9CA3AF)](LICENSE)

</div>

Every prototyping tool assumes your idea arrives already articulated. **brainstorm2idea (`b2i`)** owns the seam before that: it interviews a fuzzy idea through a token-budgeted Socratic dialogue, writes it as a machine-linted `brief.md`, scores it for doability, and hands it off deterministically to [idea2prototype](https://github.com/ahmed-3m/idea2prototype) — or to any stack you like. Zero dependencies, pure Node.js.

```bash
npx @ahmed-3m/brainstorm2idea init my-idea && $EDITOR brief.md
npx @ahmed-3m/brainstorm2idea check && npx @ahmed-3m/brainstorm2idea score
npx @ahmed-3m/brainstorm2idea handoff my-idea
```

```text
Brainstorm2idea check — PASS (7/7)
Brainstorm2idea score — Doability 85/100 (Grade B - GOOD)
  Not checked: prior art (no ## Alternatives).
  ✓ Mitigated OAuth/SSO: explicitly marked in Out of scope
```

## How it works

<img src="./assets/readme/workflow.svg" width="100%" alt="Pipeline: fuzzy idea → brief.md (schema b2i-brief@1) → check and score → handoff → running prototype via idea2prototype or a standalone workspace">

The brief is a contract, not a conversation log. Every stage is a single deterministic command; after a successful handoff the brief moves into the project at `<dir>/brief.md` — it is never deleted, so it can be re-checked, re-scored and refined. Handoff validates templates against the live idea2prototype catalog when reachable, falling back to the shipped set offline.

## Quickstart

### In a coding agent (Antigravity, Claude Code, ZCode)

In Claude Code, add this repo as a marketplace, then install the plugin (skill + slash commands):

```bash
/plugin marketplace add ahmed-3m/brainstorm2idea
/plugin install brainstorm2idea@brainstorm2idea
```

Claude Code namespaces plugin commands, so the plugin's `/b2i` is `/brainstorm2idea:b2i` (likewise `:b2i-dump`, `:b2i-spark`, `:b2i-export`). The short names below are for the commands copied into `.claude/commands/` or another host.

Load the `brainstorm2idea` skill or run a slash command. The agent asks 3–5 adaptive questions, drafts the brief, requests your approval, writes `brief.md`, checks and scores it, then offers handoff.

```bash
/b2i "A recipe box app that lets cooks save recipes with tags and search them offline"
```

| You have… | Run |
|---|---|
| A raw idea | `/b2i "<idea>"` — full Socratic dialogue |
| A messy transcript | `/b2i-dump "<voice memo or chat dump>"` — fast de-noiser |
| No idea yet | `/b2i-spark "developer tools"` — browse 40 curated archetypes |
| Several ideas | `b2i init <name> --output ideas/<name>.md` per idea, then `b2i list` — an ideas inbox, ranked ready before draft |
| An approved brief | `/b2i-export --format prompt` — kickoff prompt, checklist, or PRD |

### As a standalone CLI

```bash
# Scaffold a draft brief (TODO sections; check fails until you fill them)
npx @ahmed-3m/brainstorm2idea init my-app --template cli

# De-noise a raw transcript into a draft brief (file or stdin):
# infers Goal, Out of scope and the template, keeps the text under ## Source
npx @ahmed-3m/brainstorm2idea dump transcript.txt
cat voice-memo.txt | npx @ahmed-3m/brainstorm2idea dump - --output ./brief.md

# List every brief in ./brief.md + ./ideas/*.md (or a given dir), ready first
npx @ahmed-3m/brainstorm2idea list

# Lint and score a brief (file or stdin)
npx @ahmed-3m/brainstorm2idea check
npx @ahmed-3m/brainstorm2idea check --fix      # auto-repair quoting/schema/whitespace issues
npx @ahmed-3m/brainstorm2idea score -

# Browse the idea catalog, or seed a complete 100/100 brief to disk
npx @ahmed-3m/brainstorm2idea spark devtools
npx @ahmed-3m/brainstorm2idea spark --seed env-diff --output ./brief.md

# Export to an agent kickoff prompt, GitHub checklist, or one-page PRD
# (prompt and issues refuse template: none briefs; use prd or json there)
npx @ahmed-3m/brainstorm2idea export brief.md --format prompt
npx @ahmed-3m/brainstorm2idea export brief.md --format prd --output PRD.md

# Hand off: merge brief into a scaffolded workspace; the brief moves to <dir>/brief.md
npx @ahmed-3m/brainstorm2idea handoff my-app                  # via idea2prototype
npx @ahmed-3m/brainstorm2idea handoff my-app --target raw     # zero-dep markdown workspace (Python, Go, Rust…)
```

## The brief contract (`b2i-brief@1`)

One `brief.md` in your working directory:

```markdown
---
schema: b2i-brief@1
template: web            # web | api | cli | worker | library | none
distilled: Recipe box that lets cooks save recipes with tags and search them offline
---
# Recipe Box

## Goal
- Save recipes with tags
- Search and filter recipes offline

## Core flows
1. Save recipe: user submits title, ingredients, and tags
2. Search recipes: user filters recipes by tag or ingredient offline

## Out of scope
- Cloud synchronization or user authentication
- Paid subscription or payment processing

## Demo
- Done when: I save two recipes with tags and search by a tag offline; only the matching recipe is listed

## First test
- Test: save one recipe, reload the page, confirm it is still there
- Kill if: the saved recipe does not survive a reload in a plain browser

## Risks & assumptions
- ASSUMPTION: browser local storage or IndexedDB is sufficient for offline data

## Notes
- Keep UI minimal and keyboard-friendly

## Alternatives
- Paprika: paid recipe manager with cloud sync. Differs by: free, offline-only, no account
- A notes app: free-form text anywhere. Differs by: structured tags and ingredient search
```

`b2i check` enforces seven hard rules — schema, name, template, goal (1–3 bullets), flows (1–3 numbered), out-of-scope (≥1 bullet), distilled (≤200 chars) — and surfaces at most three notes, failures first, so agent iterations stay cheap. A `TODO:` placeholder left in Goal, Core flows or Out of scope fails the check, so `init` and `dump` output is a draft until it is filled in; `export` and `handoff` refuse placeholder briefs. An indented sub-bullet under a Goal, flow or Out-of-scope item is a note on that item, not an item of its own — caps and minimums count top-level items only. Items too short to build from ("do it") warn and cost score. `## Alternatives` is optional and never fails a check; when it is missing or thin, `check` adds a warning, because the score measures shape, not whether the tool already exists. Optional `## Demo` and `## First test` sections (1–2 bullets each) record the observable done-when and the cheapest test of the riskiest assumption with its kill criterion; both carry through every `export` format and `handoff`. Optional `## Invariants` bullets (≤5) list rules every flow must obey and do not count toward the flow cap.

## Doability scoring (`b2i score`)

`b2i score` answers "can this actually be prototyped in a weekend?" on a 0–100 scale with letter grades:

- **Scope discipline (30 pts)** — rewards explicit non-goals.
- **Rabbit-hole immunity (40 pts)** — detects high-risk patterns (`auth`, `payments`, `multi-tenant`, `crypto/blockchain`, `custom ML training`, `native apps`, `real-time video/audio`, `offline sync`, `real-time collaboration`, `push notifications`, `maps/geo`). Marked in `## Out of scope` → safely mitigated; named in a `RISK:`/`ASSUMPTION:` line in `## Risks & assumptions` → acknowledged false alarm (−5 instead of −15); left in `## Core flows` → advisory deduction; cut only as the real thing while Goal/flows build a mock → reported as mocked (no credit, no deduction). Sample data (quoted strings in code spans, `key=value`) and "no"/"zero" mentions ("no auth") are ignored.
- **Template fit (30 pts)** — concise goals, demoable flows, explicit `ASSUMPTION:` / `RISK:` tags.

The number is labeled **Doability** because it measures shape, not judgment. When a brief has no or thin `## Alternatives`, or its scope crosses a trust boundary (merge/deploy, credentials, runs code, agent, webhook, CI, payment) with no `TRUST:` line, `score` adds one line saying so, e.g. `Not checked: prior art (no ## Alternatives), trust boundaries (merge/deploy, runs code in scope, no TRUST: lines).` It prints nothing extra when both are satisfied or don't apply. `--json` carries the same verdicts as an additive `judgment` object: `alternatives` (`ok` | `thin` | `missing`), `trust` (`n/a` | `ok` | `missing`), `trustTriggers`, and `scopedOutSafety`.

Every score ends with one `Next:` line: the single most efficient move for that brief. Blockers come first (check errors, an uncut rabbit hole, missing `TRUST:` lines, a two-product brief, a grade below B). A `template: none` brief points to `export --format prd`. When nothing blocks, it recommends building with [idea2prototype](https://github.com/ahmed-3m/idea2prototype) and prints the exact command:

```text
  Next: Clear enough to build. Hand it to idea2prototype, which scaffolds the web project and merges this brief into PROTOTYPE.md (https://github.com/ahmed-3m/idea2prototype).
        b2i handoff ./recipe-box
```

`--json` adds the same as `next: { kind, text, command }`, and `recommendNext(scoreBrief(md), path)` is exported. The agent skill follows the same rule in chat: every choice leads with one `(Recommended)` option picked for the cheapest path to a working prototype.

## Programmatic API

```js
import { validateBrief, scoreBrief, fixBrief, exportBrief } from '@ahmed-3m/brainstorm2idea';

const validation = validateBrief(briefMarkdown);
const { score, grade } = scoreBrief(briefMarkdown);
console.log(`Doability: ${score}/100 (${grade})`);
```

Subpath exports are also available for `./parser`, `./sparks`, and `./constants`, with zero external dependencies and pure ESM throughout.

## Why not X?

| Dimension | `b2i` | `/grill-me` | GitHub Spec Kit | BMAD-METHOD |
|---|---|---|---|---|
| **Primary stage** | Fuzzy idea → brief | Plan → polished plan | Requirements → code | PRD → epics |
| **Automated linting** | 7 hard checks | Manual agent review | PR checks / schema | Manual review |
| **Doability scoring** | 0–100, rabbit-hole quarantine | Conversational | Static guidelines | Persona reviews |
| **Downstream handoff** | 1-step scaffold | None | Manual scaffolding | Manual creation |
| **Runtime overhead** | **Zero npm deps** | Prompt command | Node / Python CLI | 30-persona overhead |
| **Token discipline** | ≤3 failure notes | Full context | Full spec | Very heavy |

`b2i` is not a planner and not a scaffolder — it is the lintable contract *between* your idea and the tools that build it.

## Idea discovery (`b2i spark`)

For blank-canvas paralysis: 40 curated prototype archetypes across 6 domains (`devtools`, `productivity`, `local-ai`, `automation`, `cli`, `web`) — including frequently requested starters like a browser extension (`link-grabber`), a Discord standup bot (`discord-standup`), a CSV cleaner, a flashcard trainer, and a terminal game. Every archetype passes `b2i check` 7/7 and scores 100/100 with rabbit holes pre-quarantined.

## Benchmarks & dogfood

### Does it help?

A pre-registered A/B re-run ([full report](docs/evals/2026-10-26-ab-rerun-results.md)) had an agent build each of 8 ideas twice — once with `b2i`, once without. With `b2i` the agent built **9 unrequested trap features, against 22 without**; it matched the goal at least as well (mean goal match 0.938 vs 0.813), cost $4.89 vs $6.64, and took 80.8 vs 129.1 minutes in total. Limits: n = 1 per idea, one model, and the grader is the same model family.

### Engine regression check

The [pre-registered suite](benchmarks/specs.md) defines 5 canonical ideation scenarios (rambling voice memo, Frankenstein SaaS, infra rabbit hole, library utility, non-software idea) with a fixed evaluation rubric. `tests/benchmarks.test.mjs` executes them on every CI run (Node 18/22/24, Linux + Windows); the full suite finishes in a few seconds.

The table below is a regression check of the engine against the rubric's ideal target briefs — the repo's own hand-written briefs for those scenarios, re-measured on every CI run (`v0.4.x`). It shows the linter accepts good briefs; it does not show that `b2i` produces them:

| # | Scenario | Challenge | Template | `b2i check` | `b2i score` | Rabbit holes quarantined |
|---|---|---|---|---|---|---|
| 1 | PlantPulse | Rambling voice memo → de-noised brief | `web` | 7/7 | **100/100 A** | 2 (auth, payments), 0 leaked |
| 2 | PawsOnDemand | Frankenstein SaaS → scope-cut | `web` | 7/7 | **100/100 A** | 2 (payments, native app), 0 leaked |
| 3 | CollabMark | Distributed-infra rabbit hole → simplicity | `web` | 7/7 | **100/100 A** | 2 (OAuth/SSO, distributed infra), 0 leaked |
| 4 | kv-log-parse | Zero-dep library utility | `library` | 7/7 | **100/100 A** | 0 (none present) |
| 5 | Kreuzberg Book Swap Cafe | Non-software honesty check | `none` | 7/7 | **100/100 A** | 1 (payments), 0 leaked |

Every scenario also satisfies the rubric's scope-discipline limits: 2 goals, 3 flows, 3–5 explicit non-goals, and honest `template: none` classification for the non-software case.

- [dogfood/chunk-summarizer](dogfood/chunk-summarizer) — a real library prototyped end-to-end using `b2i export` + raw handoff.

## Community

- [Contributing](CONTRIBUTING.md) — zero-setup dev environment (no `npm install` — really), architecture map, and the non-negotiable constraints.
- [Discussions](https://github.com/ahmed-3m/brainstorm2idea/discussions) — ideas, questions, and show-and-tell.
- [Issues](https://github.com/ahmed-3m/brainstorm2idea/issues) — bugs; grab something labeled [`good first issue`](https://github.com/ahmed-3m/brainstorm2idea/labels/good%20first%20issue).

## License

MIT © The Brainstorm2Idea Authors

---

**By Ahmed Mohammed** — AI/ML engineer, Linz · [Portfolio](https://ahmed-3m.github.io) · [LinkedIn](https://www.linkedin.com/in/ahmed-3m/)
