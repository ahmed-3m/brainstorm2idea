---
name: brainstorm2idea
description: Turn a rough, fuzzy, or unformed idea into a linted prototype brief (b2i-brief@1) through a fast, token-budgeted dialogue (3-5 questions max) and hand off to idea2prototype (i2p). Use before scaffolding new projects or when brainstorming scope.
---

# Brainstorm2Idea — fuzzy ideas into linted prototype briefs

`brainstorm2idea` (`b2i`) is the pre-stage of `idea2prototype` (`i2p`): it turns an unformed idea, chat dump, or voice transcript into a machine-lintable prototype brief (`b2i-brief@1`) through an adaptive dialogue, then recommends — never requires — a next step: scaffolding with [idea2prototype](https://github.com/ahmed-3m/idea2prototype) (`i2p new`), a zero-dependency `PROTOTYPE.md`, an export, or simply keeping the brief.

## The tool

The engine is one zero-dependency Node script (Node >= 18.17):

```bash
node "<skill-base>/scripts/brainstorm2idea.mjs" <command>
# or if installed globally / via npx:
b2i <command>
```

`<skill-base>` is this skill's directory. Below and in the `/b2i*` commands, `b2i <command>` is shorthand: if `b2i` is not on PATH, run the `node "<skill-base>/…"` form instead. Commands:

- `check [brief|-] [--fix] [--json]` — run 7 hard lint checks on `brief.md` or stdin (compact verdict, max 3 failure notes); `--fix` rewrites mechanical issues in place (frontmatter value quoting, missing schema key, trailing whitespace — file paths only, never invents content)
- `score [brief|-] [--json]` — compute 0–100 Doability & Rabbit-Hole score (grade A–F; exit 0 for any scoreable brief, exit 1 when the brief fails the 7 checks); `--json` includes structured per-category sub-scores (`categories.scope`, `categories.rabbitHoles`, `categories.alignment`) with the evidence behind each, plus an additive `judgment` object (`alternatives`, `trust`, `trustTriggers`, `scopedOutSafety`). Human output labels the number `Doability` and adds one `Not checked:` line when prior art or trust boundaries are open; relay that line to the user rather than presenting the score as a verdict on the idea
- `spark [category] [--seed <id>] [--output <path>] [--force] [--json]` — browse 40 curated prototype archetypes or seed a complete `brief.md` (devtools, productivity, local-ai, automation, cli, web)
- `init <name> [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]` — scaffold a starter `brief.md` with TODO sections (for humans working outside an agent; refuses to overwrite an existing brief unless `--force`)
- `dump [file|-] [--output <path>] [--force] [--json]` — de-noise a raw voice transcript or rambling dump into a draft brief skeleton
- `export [brief|-] [--format prompt|issues|prd|json] [--output <path>] [--json]` — export approved brief to Agent Kickoff Prompt, GitHub Task Checklist, One-page PRD, or JSON
- `handoff <dir> [--brief <path>] [--target i2p|raw] [--i2p <version|path>] [--dry-run] [--json]` — pre-flight check + scaffolding; (i2p target) validates the template against the live i2p template set when reachable, falling back to the shipped set offline; use a fresh, empty <dir> such as `./<slug>`, not `.`. The i2p target refuses a non-empty <dir> before calling i2p, and raw refuses to overwrite an existing PROTOTYPE.md:
  - `--target i2p` (default): invokes `i2p new <dir>`, then merges brief into `<dir>/PROTOTYPE.md`
  - `--target raw`: scaffolds standalone `<dir>/PROTOTYPE.md` with zero dependencies (for Python, Go, Rust, or non-i2p stacks)
- `list [dir] [--json]` — print schema version (`b2i-brief@1`) and supported templates, then list the briefs found in `./brief.md` + `./ideas/*.md` (or `<dir>/*.md`, not recursive) with status (ready/draft), score, name, distilled — an ideas inbox, ready before draft, then score, then name

---

## Workflow: Destination Fixed, Journey Free

Only two rules are non-negotiable:
1. **Approval Gate:** Never write `brief.md` to disk until the user explicitly approves the drafted brief in chat. (Self-verify all 7 lint constraints before presenting).
2. **Verified Exit:** The brainstorming session does not end until `b2i check` passes cleanly (or the human explicitly says stop).

### Pre-Check on Session Start
Before intake, check if `brief.md` exists in current directory. If present, ask in one line whether to resume/refine or start fresh.

### Dynamic Moves
The journey is free — adapt to the idea:
- **Reframe:** When the idea is ambiguous, propose 2–3 sharp alternative framings and let the human pick. When they pick one, record each rejected framing as a `## Notes` bullet `Considered: <framing>; rejected because <reason>` (at most 2).
- **Scope-cut:** Propose what to drop to reach prototype size. The limits (max 3 goals, max 3 core flows) are the doability mechanism.
- **Doability challenge:** Push back when a flow cannot be demoed in a prototype.
- **Zero-question mode:** If the user provides a detailed dump, go straight to a draft. Every unconfirmed detail becomes an `ASSUMPTION:` line.
- **Native tools:** Read local files, inspect existing repos, search web, or consult project context mid-dialogue.

### Explicit Doability Duty
Before drafting, resolve:
1. **Who already does this?** Name the 2–3 nearest existing tools (use web search when your host has it; this costs no question) and record them in `## Alternatives` as `- <Name>: <what it does>. Differs by: <how this brief differs>`. If nothing differs, say so and offer a reframe. Don't proceed silently: `b2i score` measures shape, so a well-formed clone still scores 100.
2. Which `i2p` template fits (`web | api | cli | worker | library | none`) and why. A physical, offline or event idea (a café, a shop, a meetup) defaults to `template: none`; reframing it into an app is a new idea, so offer it as one multiple-choice option and use it only on the human's yes.
3. **One product.** If the idea joins two deliverables that would each work alone (could you ship either half without the other?), pick one, park the other in `## Out of scope`, and say so. Don't merge them into "one tool that does both".
4. The smallest demoable slice (`## Core flows`, 1–3 items). A mock of an out-of-scope item is still in scope: "checks out through a mock ledger" builds a checkout. Either cut the whole thing or count the mock as a flow; don't list only the real version as cut.
5. **Demo and first test.** Write one `## Demo` bullet — a `Done when:` line naming what you can see or run when the prototype works — and a `## First test` bullet: the cheapest test of the riskiest assumption plus its `Kill if:` criterion. Infer both from the dialogue; mark unconfirmed parts as `ASSUMPTION:`; spend no extra question on them.
6. The riskiest assumptions (`RISK:` / `ASSUMPTION:` lines).
7. **Trust boundaries**, when scope merges, pushes, deploys or releases; holds a token, credential, secret or API key; runs tests, code or scripts; or involves an agent, webhook, CI workflow or payment. Answer four questions: (1) who acts, and with which credential; (2) what untrusted input reaches that actor; (3) what crosses a job/process boundary and is trusted on arrival; (4) who configures the tool, and can the thing being judged change that config. Spend at most 1 multiple-choice question on them (inside the 3–5 budget, hard cap 8); record the answers as `TRUST:` lines, or `ASSUMPTION:` lines when unconfirmed. Never park a safety control (sandbox, isolation, least privilege, secrets handling) in `## Out of scope` as if it were a feature: keep it, or write a `TRUST:` line saying how v0 is safe without it.

### Efficiency Recommendations (always)
Every session gives the user 2–3 concrete, prioritized one-line recommendations that make the project cheaper and faster to build, once alongside the draft brief and again (refreshed) after `b2i score`. Mark the single best one `(Recommended)`. Draw them from what the dialogue already established — never spend a question on them:
- **Reuse before rebuild:** integrate, extend or fork the nearest tool from `## Alternatives` instead of rebuilding what it already does.
- **Smallest stack:** the lightest `template` (or `none`) and fewest moving parts that still demo the core flow; say what heavier choice it avoids.
- **Scope cut:** the one flow, integration or feature to park in `## Out of scope` that saves the most effort.
- **Fastest demo path:** the shortest route to the `## Demo` "Done when" moment (mock data, local-only, single user).
- **Cheapest first test:** how to run the `## First test` before writing most of the code (a script, a manual run, five users).
Each line names a specific action and what it saves (e.g. "(Recommended) Wrap the GitHub CLI instead of calling the REST API — no auth flow to build"). Skip generic advice; if nothing concrete applies, give fewer lines.

Flows that cannot be demoed belong in `## Out of scope`. If the idea is not software-prototype doable, say so honestly and offer to reshape or output `template: none` (brief-only mode).
Non-software idea (physical, offline, event): write `template: none`, finish with check + score + `export --format prd` (or `--format json`) — `--format prompt` and `--format issues` refuse a non-software brief, and handoff will politely decline; do not force a software template. If your brief says the idea is physical but picks a software template, `check` warns (`physical idea:`).

### Fallback Rhythm (for vague ideas)
1. Accept raw input without judgment.
2. Infer every field already implied.
3. Ask adaptively, **one question at a time**, multiple-choice when possible (expect 3–5, hard cap 8; stop early when remaining unknowns can be recorded as low-risk `ASSUMPTION:` lines).
   - **Interactive Modal Guidance:** When your host has a multiple-choice question tool (e.g. `AskUserQuestion`, `ask_question`), use it to render interactive multiple-choice options (prefixing the best prototype path with `(Recommended)`). This minimizes typing overhead for the user.
4. If the dump is secretly two projects, split them and brief one first.

### Dump De-noiser Protocol (`/b2i-dump`)
When the user triggers `/b2i-dump` or pastes an unformatted voice memo, audio transcript, or rambling brainstorming stream:
1. **De-noise aggressively:** Strip conversational fluff, meta-comments, and tangential tangents.
2. **Extract the Core Hook:** Identify the single user problem and the minimal viable solution.
3. **Quarantine Scope Creep:** Immediately move multi-tenancy, payments, auth, mobile apps, or complex infrastructure to `## Out of scope`.
4. **Draft Immediately (Zero-Question Mode):** Do not grill the user with questions if the transcript contains enough signal. Produce a complete `b2i-brief@1` draft immediately, using `ASSUMPTION:` tags for inferred choices.
5. **Score Check:** Verify that `b2i score` would rate it ≥ B (≥ 80/100) before presenting.

### Idea Discovery & Spark Protocol (`/b2i-spark`)
When the user has no idea, asks what to build, or seeks inspiration ("I don't know what to build", "Give me an idea for a CLI tool"):
1. **Calibrate Preference:** If underspecified, ask (multiple-choice tool if available) to determine their interest area (`devtools`, `productivity`, `local-ai`, `automation`, `cli`, `web`) and desired form factor.
2. **Match Curated Archetypes:** Query `b2i spark <category>` (or search the 40 built-in archetypes) and present 2–3 sharp prototype seeds.
3. **Seed & Review:** When the user picks a concept, output or seed the brief via `b2i spark --seed <id> --output ./brief.md`, verify with `b2i check` and `b2i score`, and present for approval.
4. **Next step (optional):** Follow the Fixed Tail below — recommend `b2i handoff ./<slug>` (idea2prototype) and let the user choose.

### Many Ideas at Once
When the user is juggling several ideas, keep them all: write each as its own brief at `ideas/<slug>.md` (via `--output`, which creates the folder), compare them with `b2i list` (status, score and name per brief), and brief or hand off one idea at a time. `list` only shows candidates; once the user picks one, carry its path through the Fixed Tail: `b2i check ideas/<slug>.md`, `b2i score ideas/<slug>.md`, and `b2i handoff ./<slug> --brief ideas/<slug>.md`. Never fall back to `./brief.md`, which may hold a different idea.

### Export Protocol (`/b2i-export`)
When the user wants to hand off the brief to an external AI agent, project board, or product documentation:
1. **Agent Kickoff Prompt (`--format prompt`):** Generates a ready-to-paste instruction prompt for Claude Code, Cursor, Copilot, ChatGPT, or Antigravity with strict scope guards; `## Invariants` become hard constraints and `TRUST:` lines become security requirements.
2. **GitHub Task Checklist (`--format issues`):** Generates Phase 1 (Scaffolding), Phase 2 (Core Flows), and Phase 3 (Scope Guard & Acceptance Criteria) Markdown checkboxes.
3. **One-Page PRD (`--format prd`):** Generates a formatted PRD with problem statement, non-goals, template architecture constraints, and alternatives (prior art).
4. **Machine-Readable JSON (`--format json`):** Emits structured JSON with parsed sections (including `alternatives`, `invariants`, `trust`), 0–100 doability scoring, and the `judgment` verdicts.

### Fixed Tail & Skill Chaining
1. Present the draft brief in chat for human approval, followed by 2–3 Efficiency Recommendations.
2. Once approved, write `./brief.md` (or the inbox path the user picked, e.g. `ideas/<slug>.md`) and immediately execute `b2i check <path>` and `b2i score <path>` on that same path; for a non-default path, hand off with `--brief <path>`.
3. If check fails, fix the named field, re-run, and output the verdict only.
4. If score flags unmitigated rabbit holes (e.g. auth, billing, multi-tenancy in core flows), surface a 1-line advisory note suggesting to move them to `## Out of scope`.
5. Give the refreshed Efficiency Recommendations (2–3 lines, one `(Recommended)`).
6. **Recommend a next step — the user decides.** Once check passes, recommend [idea2prototype](https://github.com/ahmed-3m/idea2prototype) (`i2p`) in one or two lines: it turns this brief into a runnable project scaffold with `PROTOTYPE.md` (plus `AGENTS.md` when the template ships one), so the coding agent starts building the core flows without re-explaining the idea. It is a recommendation, never a requirement: offer the options (multiple-choice tool if available) and do only what the user picks:
   - `(Recommended)` `b2i handoff ./<slug>` — scaffold via idea2prototype (Node/TS `web | api | cli | worker | library`)
   - `b2i handoff ./<slug> --target raw` — standalone `PROTOTYPE.md`, zero dependencies (Python, Go, Rust, custom stacks)
   - `b2i export --format prompt|issues|prd` — take the brief to another agent, board or doc
   - Stop here — the linted brief is the deliverable
   For `template: none`, skip handoff and recommend `export --format prd`. Use a fresh subdirectory named after the project (`./<slug>`), never `.`: i2p only scaffolds into a new or empty directory, and handoff refuses a non-empty one and suggests `./<slug>`.
7. If the user hands off and it succeeds, immediately read `<dir>/AGENTS.md` (or `<dir>/CLAUDE.md` / `<dir>/PROTOTYPE.md`) so the user can continue straight into the build loop without repeating context.

---

## The Brief Contract (`b2i-brief@1`)

```markdown
---
schema: b2i-brief@1
template: web            # web | api | cli | worker | library | none
distilled: Recipe box that lets cooks save recipes with tags and search them offline
---
# Recipe Box

## Goal
- One sentence per bullet, max 3

## Core flows
1. Named flow, one sentence (1–3 total)

## Out of scope
- Explicit non-goal (at least 1 required)

## Demo
- Done when: <what you can see or run when the prototype works> (optional, 1–2 bullets)

## First test
- Test: <cheapest check of the riskiest assumption>. Kill if: <result that ends the idea> (optional, 1–2 bullets)

## Risks & assumptions
- RISK: ...
- ASSUMPTION: inferred by the agent, not confirmed by human — strike or keep
- TRUST: who acts with which credential on what input, and why that is safe (when scope crosses a trust boundary)

## Notes
- Free-form: constraints, preferences, data sources (optional, ≤6 bullets)

## Alternatives
- Nearest existing tool: what it does. Differs by: how this brief differs (optional, 2–3 bullets)

## Invariants
- A rule every flow must obey, e.g. the change being judged never edits its own gate (optional, ≤5 bullets)
```

The 7 hard checks never require `## Alternatives`; `b2i check` warns when it is missing, has fewer than 2 bullets, or a bullet lacks `Differs by:`. When the active scope (name, distilled, Goal, flows) matches a trust trigger (`TRUST_TRIGGERS`: merge/deploy, credentials, runs code, agent, webhook, CI/workflow, payment), `check` warns if `## Risks & assumptions` has no `TRUST:` line, and warns about each `## Out of scope` bullet that cuts a safety control (sandbox, isolation, containers, untrusted code, least privilege, permissions, secrets) unless a `TRUST:` line covers it. Neither moves the score. Both trust triggers and rabbit holes skip sample data (quoted strings inside code spans such as `parse('svc=payments')`, `key=value` tokens) and "no"/"zero" mentions ("zero API keys", "no auth"); "never merges without CI" still counts. When `## Out of scope` cuts only the real version of a rabbit hole ("represented by a mock ledger") while Goal/flows still build a mock, `score` reports it as `◐ Mocked` (`categories.rabbitHoles.mocked`), not as mitigated. `check` also warns (`two-product smell:`) when the brief justifies a merge ("one tool doing both jobs", "two tools in one"). `## Invariants` is optional and does not count toward the 3-flow cap; `check` warns above 5 bullets, and `score` tips you to add it when a trust trigger fires and the section is absent. `## Demo` ("done when" the prototype works) and `## First test` (cheapest test of the riskiest assumption + `Kill if:`) are optional 1–2 bullet sections: TODO placeholders in them never fail `check` and an unfilled section is never exported or handed off; `check` warns above 2 filled bullets, and a missing `## Demo` earns a `score` tip (the number never moves). `init` and `dump` scaffold both with a TODO each.

## Token Discipline
- Edits are diff-sized; never re-print the full brief on minor tweaks.
- Report verdicts, not raw logs.
- Scaffolding via `b2i handoff` costs zero LLM output tokens.
