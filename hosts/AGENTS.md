# AGENTS.md — use brainstorm2idea in this project

Copy this file into any project where your coding agent should brainstorm ideas into prototype briefs with brainstorm2idea before building.

You have `brainstorm2idea` (`b2i`) available — a zero-dependency ideation-to-brief tool and the upstream pre-stage for `idea2prototype` (`i2p`). If the npm package is not installed globally or via npx, run the engine script directly:
`node <path-to-brainstorm2idea-repo>/skills/brainstorm2idea/scripts/brainstorm2idea.mjs <command>`

## Commands

- `npx @ahmed-3m/brainstorm2idea init <name> [--template t]` — scaffold a `brief.md` with TODO sections (`check` fails until they are filled)
- `npx @ahmed-3m/brainstorm2idea dump [file|-] [--output <path>]` — sort a raw transcript into a draft brief (wants → Goal, deferrals and rabbit holes → Out of scope, full text under `## Source`)
- `npx @ahmed-3m/brainstorm2idea spark [category] [--seed <id>]` — browse 40 curated archetypes or seed a complete brief
- `npx @ahmed-3m/brainstorm2idea check [brief] [--fix]` — verify `brief.md` against the 7 hard rules of `b2i-brief@1`
- `npx @ahmed-3m/brainstorm2idea score [brief] [--json]` — Doability score (0–100) plus what it did not check (prior art, trust boundaries)
- `npx @ahmed-3m/brainstorm2idea export [brief] --format prompt|issues|prd|json` — kickoff prompt, task checklist, one-page PRD, or JSON
- `npx @ahmed-3m/brainstorm2idea handoff ./<slug> [--target i2p|raw] [--dry-run]` — lint brief, scaffold via `i2p new` (or a plain `PROTOTYPE.md` with `--target raw`), merge brief into `<slug>/PROTOTYPE.md`, and move the brief to `<slug>/brief.md` (the brief is never deleted). Use a fresh subdirectory, never `.`
- `npx @ahmed-3m/brainstorm2idea list [dir]` — print schema version (`b2i-brief@1`) and supported templates, then rank the briefs in `./brief.md` + `./ideas/*.md` (ready first, by score)

## Workflow

1. Start with fuzzy input. Ask 3–5 adaptive questions to identify the template (`web|api|cli|worker|library|none`), 1–3 core flows, and out-of-scope non-goals.
2. Inferred details become `ASSUMPTION:` bullets in `## Risks & assumptions`. Name the 2–3 nearest existing tools in `## Alternatives` (`- <Name>: <what it does>. Differs by: <how this differs>`); if nothing differs, say so and reframe. When scope merges, deploys, holds credentials, runs code, or involves an agent, webhook, CI or payment, add `TRUST:` lines saying who acts with which credential on what untrusted input; never scope out a safety control such as sandboxing.
3. Present draft brief for explicit human approval before touching disk.
   At every choice, lead with one `(Recommended)` option and a one-line why, picked for the cheapest path to a working prototype: reuse an existing tool before building, cut rabbit holes, use the smallest stack, run the first test before adding flows.
4. On approval, write `brief.md` and run `npx @ahmed-3m/brainstorm2idea check`, then `score`; relay its `Next:` line and fix what it names first.
5. When `Next:` names a handoff, tell the user the idea is clear enough to build and recommend [idea2prototype](https://github.com/ahmed-3m/idea2prototype) as the next step; on their go-ahead run `npx @ahmed-3m/brainstorm2idea handoff ./<slug>` to scaffold directly into it.
6. Read the file the handoff output names (`<slug>/AGENTS.md` when the template ships one, else `<slug>/PROTOTYPE.md`) and proceed to building Core Flow 1.
