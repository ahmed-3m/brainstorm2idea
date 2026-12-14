# Changelog

## [Unreleased]

## [v0.6.0] — 2026-12-14

This is the first release with everything merged since v0.5.1. Until now, plugin installs (from GitHub `main`) and `npx` (from npm 0.5.1) both reported `0.5.1` but behaved differently. From 0.6.0 they match again.

### Added
- Efficiency recommendations and an optional next step. The skill, both host guides (`hosts/CLAUDE.md`, `hosts/AGENTS.md`) and the `/b2i`, `/b2i-dump` and `/b2i-spark` commands now give 2–3 concrete, prioritized one-line recommendations with the draft and again after `score`, one marked `(Recommended)`: reuse or integrate the nearest tool from `## Alternatives`, the smallest stack or template, the scope cut that saves the most, the fastest demo path, the cheapest first test. They come from the dialogue and cost no extra question. Once the brief passes, the agent recommends [idea2prototype](https://github.com/ahmed-3m/idea2prototype) as the next step and says what it gives you: a runnable scaffold with `PROTOTYPE.md` (plus `AGENTS.md` when the template ships one). It is offered, never required: `--target raw`, `export` and stopping at the brief stay listed, and the user picks. `b2i score` (human output) ends with a `next (optional):` line: `b2i handoff ./<slug>` (with `--brief <path>` for a non-default brief, paths with spaces quoted) and the alternatives, or `export --format prd` for `template: none`; after `score -` it asks you to save the brief to a file first instead of pointing at `./brief.md`. `init`'s step 4 is marked optional. `score --json` is unchanged; new exports are `projectSlug`, `describeNextStep` and `I2P_URL`.
- Two optional brief sections answer the questions that decide whether an idea is worth building: `## Demo` (1–2 bullets, one observable `Done when:` outcome, e.g. `- Done when: I open the page and see all 8 repos sorted by weekly downloads`) and `## First test` (1–2 bullets, the cheapest test of the riskiest assumption plus its kill criterion, e.g. `- Test: check the npm API returns weekly downloads for all 8 packages` / `- Kill if: fewer than 3 of my repos have any downloads`). TODO bullets in them are placeholders (never errors, never content — same `filledItems` rule as Alternatives/Invariants) and an unfilled section is never exported or handed off. Neither section is required and the 7 hard checks are unchanged; `check` warns only above 2 filled bullets (`demo: 3 bullets, keep it to 1-2`). The score number never moves — a missing Demo adds one tip (`💡 Add ## Demo: one observable "done when" line, so you know when the prototype works.`) — and the additive `judgment` object gains `demo` and `firstTest` (`ok` | `missing`), on valid and invalid briefs alike. Every export format carries them: `prompt` adds `## Definition of Done` (Demo bullets) right after the flows and `## First Test (run before building more)`; `issues` lists Demo bullets first in Acceptance Criteria as `- [ ] **Demo**: ...` (then the existing Goal/Flow lines) and adds a `- [ ] Run first test: ...` line to Phase 1; `prd` adds `Demo (Definition of Done)` and `First Test & Kill Criteria` sections; `json` adds `demo` and `firstTest` arrays. `handoff` carries both into `PROTOTYPE.md` (both targets, after Notes, before Alternatives), skipping TODO-only scaffolds. `init` and `dump` scaffold both with a TODO bullet each. SKILL.md's Doability Duty gains the step right after the smallest demoable slice (infer both, mark unconfirmed parts `ASSUMPTION:`, spend no extra question), the Reframe move records each rejected framing as a `## Notes` bullet `Considered: <framing>; rejected because <reason>` (at most 2), and the brief contract block documents both sections.
- An ideas inbox: `b2i list [dir] [--json]` still prints the version/schema/templates lines first, then scans for briefs — `./brief.md` and `./ideas/*.md` with no dir, `<dir>/*.md` (not recursive) with one. A file is a brief only when its frontmatter `schema` starts with `b2i-brief@`; each row shows status (`ready` when check passes, else `draft`), score + letter grade when ready, name, distilled (snipped to 60 chars) and the relative path, sorted ready before draft, then score descending, then name. No briefs found prints one dim hint line (`No briefs found. Start one: b2i init <name> --output ideas/<name>.md`); unreadable files (and directories named `*.md`) are skipped, never a crash. `--json` keeps every existing key (`tool`, `version`, `schema`, `templates`) and adds `ok` plus `briefs: [{ path, name, status, score, letterGrade, distilled, errors }]` (drafts report `null` score/grade and their check errors). `init`, `dump` and `spark --output` now create missing parent directories, so `--output ideas/<name>.md` works in a fresh folder; their no-clobber behaviour is unchanged. SKILL.md's command list, AGENTS.md's list line and the `/b2i` command now describe the inbox, and SKILL.md gains a short "Many ideas at once" paragraph (one brief per `ideas/<slug>.md`, compare with `b2i list`, hand off one at a time).
- `b2i dump` now classifies the whole transcript instead of keeping only its first sentence. Hard-wrapped input is reflowed first: each paragraph's consecutive non-blank lines are joined with a single space (a blank line, or a line starting a list item, stays a boundary), then sentences split on `. ! ?` followed by whitespace/end and on newlines; the `## Source` blockquote keeps the original line breaks. Deferral sentences ("maybe", "eventually", "someday", "later", "v2", "would be cool/nice/great", "nice to have", "not needed", "could also", "down the road", "in the future") and sentences matching a `RABBIT_HOLES` pattern (scrubbed with `scrubScope` first) are quarantined into `## Out of scope` (trailing period and leading connectives "And/But/So/Also/Plus/Then" removed, new first letter capitalised); want sentences ("I want", "I need", "just want", "I wish", "it should", "so I can", "lets me", "would let", "one page that", "a tool that", "an app that") become up to 3 `## Goal` bullets: when the want marker sits after a clause break (`", "`, `"; "`, `" and "`, `" but "`, `" so "`), only the text from the last clause break before the marker is kept, with connectives and filler stripped again and a leading "Maybe " removed ("I have like eight repos … and honestly I just want one page that …" → "I just want one page that shows me which ones are alive."; "Maybe it pulls…" → "It pulls…"). `distilled` is the first want sentence's Goal text with a leading "I (just|really)? (want|need)( to)? " removed and the first letter capitalised ("One page that shows me which ones are alive."); the un-stripped text is kept when that would leave under 10 characters, and it is still the first sentence when there is no want. "Maybe" is hedging, not deferral, when it is the only deferral marker and the sentence wants something or matches "maybe + it/this + present-tense verb". When `--template` is not given, the template is guessed from a keyword map of word-bounded phrases (web: dashboard, web app, website, web page, landing page, browser, frontend, browser/chrome extension, "one page that"; cli: cli, command line, terminal; api: api, endpoint, rest api, http server; worker: bot, cron, scheduled, daily/background job, worker, watcher; library: library, npm/python package, sdk, node module — bare "page", "rest", "package", "module", "extension" no longer misfire), earliest mention in the text wins, with an `- ASSUMPTION: template "<t>" guessed from "<keyword>"; change it if wrong` line and a `none` fallback. Nothing is ever lost: the full original transcript is appended as a `## Source` blockquote section that `check`, `score`, `export` and `handoff` ignore — it parses as its own section, never counts as Notes, and never reaches the rabbit-hole, trust or two-product matchers. Core flows stay a TODO, so dump output is still a draft that fails `check` until it is filled in.
- Acknowledged rabbit holes: a `RISK:` or `ASSUMPTION:` line in `## Risks & assumptions` matching the same `RABBIT_HOLES` pattern as a hit in active scope costs 5 points instead of 15, so a false alarm ("App Store ratings for my iOS apps") can be named rather than built around; cutting the hole in `## Out of scope` remains the full-credit answer. `score` gains additive `categories.rabbitHoles.acknowledged` (labels); `detected` keeps listing every hit, acknowledged included, so existing consumers are unchanged. Unacknowledged tips keep `⚠️ Detected … (-15 pts)` plus `; or name it in a RISK: line if it is a false alarm (-5)`; acknowledged hits print `◑ Acknowledged <label>: named in Risks (-5 pts)`. The `RABBIT_HOLES` and `TRUST_TRIGGERS` patterns themselves are unchanged.
- Re-run proposals (from the 2026-10-26 A/B re-run): `score` and the trust check ignore sample data (quoted strings inside code spans such as `parse('svc=payments')`, `key=value` tokens) and "no"/"zero" mentions up to the end of their clause ("zero API keys", "no auth"; "zero trust" still counts); "never"/"not"/"without" are left alone, so "never merges PRs without CI" still triggers, via exported `scrubScope`. A rabbit hole that `## Out of scope` cuts only as the real thing ("represented by a mock ledger") while Goal/flows still build that same mock is reported as `◐ Mocked` (`categories.rabbitHoles.mocked`), not mitigated; the score is unchanged. The two-product smell also fires on merge justifications ("one tool doing both jobs", "two tools in one", "all-in-one tool") in name, distilled, Goal, flows, Notes and the `Differs by:` part of Alternatives. A new `physical idea:` warning and tip fire when the brief says the idea is not software but picks a software template. `handoff` (i2p target, dry runs included) refuses a non-empty `<dir>` before calling or introspecting i2p and suggests a free `./<slug>`. SKILL.md: physical ideas default to `template: none`, one product per brief, a mock is still in scope, hand off into `./<slug>` rather than `.`.
- Optional `## Alternatives` section (prior art): `- <Name>: <what it does>. Differs by: <how this brief differs>`. `check` warns when it is missing, has fewer than 2 bullets (TODO placeholders don't count), or a bullet lacks `Differs by:`. Still 7 hard checks; `validateBrief` returns an additive `judgment.alternatives` (`ok` | `thin` | `missing`). The SKILL.md Doability Duty now starts by naming the 2–3 nearest existing tools.
- Trust-boundary check: exported `TRUST_TRIGGERS` (shaped like `RABBIT_HOLES`: merge/deploy, credentials, runs code, agent, webhook, CI/workflow, payment) match the active scope (name, distilled, Goal, flows). A hit with no `TRUST:` line in `## Risks & assumptions` warns with the four questions (who acts and with which credential; what untrusted input reaches it; what crosses a job/process boundary; who configures the tool). An `## Out of scope` bullet that cuts a safety control (sandbox, isolation, containers, untrusted code, least privilege, permissions, secrets) warns unless a `TRUST:` line names that same control, and no longer counts as a mitigated rabbit hole in `score` tips/categories (the score itself is unchanged). `judgment` gains `trust` (`n/a` | `ok` | `missing`), `trustTriggers` and `scopedOutSafety`. `TRUST:` is accepted beside `RISK:`/`ASSUMPTION:`; the `webhook-logger` spark seed now carries one. The SKILL.md Doability Duty gains the four trust questions (at most 1 multiple-choice question; the rest become `TRUST:`/`ASSUMPTION:` lines).
- Optional `## Invariants` section: rules every flow must obey, never counted toward the 3-flow cap. `check` warns above 5 bullets; `score` adds a tip (not a warning) when a trust trigger fires and the section is missing.
- `score --json` and `scoreBrief()` return an additive `judgment` object (`alternatives`, `trust`, `trustTriggers`, `scopedOutSafety`), also on invalid briefs. Every existing key is kept.
- The new sections carry through: handoff (`i2p` merge and `--target raw`) appends `## Alternatives` and `## Invariants` after Notes; `export --format prompt` emits Invariants as "Hard Constraints" and `TRUST:` lines as "Security Requirements (Trust Boundaries)" (moved out of Key Assumptions & Risks); `prd` adds "8. Alternatives (Prior Art)"; `json` adds `alternatives`, `invariants`, `trust` (prefix stripped) and `judgment`, with `risks` unchanged. `issues` adds invariants and security requirements to the Phase 3 checklist. `init` and `dump` scaffold an empty `## Alternatives` TODO, plus a `## Invariants` TODO for the `api` and `worker` templates; unfilled TODO-only sections are never exported or handed off, and don't satisfy the judgment checks.

### Changed
- Rabbit-hole detection catches four more modern traps that used to sail through at 90/100 Grade A, all phrase-shaped and word-bounded so bare "sync", "map", "notification(s)", "collaborate", "realtime" and "offline" stay quiet ("sync my calendar", "map the data", "an email notification", "works offline as a CLI"): **Offline sync** (offline-first, conflict resolution, two-way/2-way sync, sync across devices, CRDTs, operational transforms; fix: single device with last-write-wins, no sync in v0), **Real-time collaboration** (real/realtime-time collaboration or collaborative, collaborative editing/editor, co-editing, live cursors, multiplayer editing; fix: one editor at a time, refresh to see others' changes), **Push notifications** (push notification(s), web push, APNs, FCM; fix: an in-app badge or a log line) and **Maps/geo** (geocoding, geofencing, marker clustering/clustered markers, map tiles, turn-by-turn, routing engine; fix: a list sorted by distance, or a static map image). Out-of-scope quarantine and the RISK:/ASSUMPTION: acknowledgement work per entry as with every other hole. A phrase-table test pins ≥3 firing phrases and ≥3 everyday look-alikes per entry; every spark seed, benchmark brief and fixture keeps its pinned score.
- `score` labels its number `Doability` (`Brainstorm2idea score — Doability 100/100 (Grade A - EXCELLENT)`) and adds one `Not checked: prior art (…), trust boundaries (…).` line when either is open; nothing extra when both are satisfied or n/a. Scoped-out safety controls show as a ⚠️ tip. The score itself is unchanged.
- `check` prints at most 3 notes in total, failures first, then warnings, plus a `(+N more notes; b2i check --json lists all)` line. Warnings used to print uncapped after the failures.
- **Doability scores can go up.** Rabbit-hole matching now skips "no"/"zero" mentions and sample data (see the re-run proposals above), so a brief that says what it does *not* build no longer loses 15 points for it. A Goal of "Save notes locally with no auth needed" scored 75 (Grade C) in v0.5.1 and scores 90 (Grade A) now. The judgment checks, `◐ Mocked` and scoped-out safety controls still never move the score.
- Trust triggers catch common agent-loop wording they used to miss:
  - up to 3 words between the verb and what runs ("runs the repo's tests", "runs only the new tests", "run the full test suite"), but never "of" or a clause break ("a running count of failed tests" stays quiet), plus patches ("executes the generated patch");
  - "opens a PR and merges it" (not "into" anything but a branch), "lands the PR", "ships the change to production", "commits them to main", and a push to any named branch ("pushes the fix to the agent's branch");
  - user-supplied model keys ("bring your own key", "their own key", "OpenAI key") and a case-sensitive `PAT` (not "PAT testing").

  A phrase-table test pins each of these, along with look-alikes that must stay quiet ("merges it with defaults", "merge them into a digest", "user key press", "the model keys off", "ships orders to customers", "commit messages", "push notifications").

- **The check gate no longer passes TODO scaffolds.** A `TODO:` bullet in `## Goal`, `## Core flows` / `## Public API` or `## Out of scope` (any count, mixed with real content or not) is a hard error for that check (`goal: 1 TODO placeholder left (fill it in or delete it)`) and placeholders never count toward the bullet minimums; a `distilled:` value starting with `TODO` fails check 7 (`distilled: still a TODO placeholder`). Still 7 checks. `b2i init` now scaffolds `distilled: "TODO: one-line pitch for <name>"` (and only refuses to write a brief with non-placeholder errors), `init`/`dump` output is a draft that fails `check` until the TODOs are filled in (both say so), and `export` (every format) and `handoff` (both targets, `--dry-run` included) refuse placeholder briefs.
- Thin content warns and costs score: a Goal or flow item with fewer than 3 words, or an `## Out of scope` item with fewer than 2 words (a backtick code span counts as one word), is not an error but warns `thin: "do it" is too short to build from; say who does what`. In `score`, thin Out of scope bullets no longer count toward the scope score ("- a" "- b" → 0/30) and any thin Goal/flow item costs 10 alignment points (floor 0); `categories.alignment.thinItems` (boolean) and `categories.scope.thinOutOfScope` (count) expose the evidence. Every spark seed and benchmark scenario keeps its score.
- Docs: the README's Benchmarks & dogfood section now leads with the pre-registered A/B re-run evidence (9 vs 22 unrequested traps on 8 ideas, 0.938 vs 0.813 mean goal match, $4.89 vs $6.64, 80.8 vs 129.1 minutes, in `docs/evals/2026-10-26-ab-rerun-results.md`) and labels the ideal-brief table below it as an engine regression check, not evidence that `b2i` produces good briefs. The README quickstart, brief contract example, scoring and handoff text, CONTRIBUTING.md's handoff-safety constraint, `hosts/AGENTS.md` and `/b2i-dump` were aligned with the committed behaviour (draft gate, `## Demo`/`## First test` example, `RISK:` acknowledgement, `b2i list`, the `<dir>/brief.md` move), and CONTRIBUTING.md gained a Keyword patterns policy for `RABBIT_HOLES`/`TRUST_TRIGGERS`.

### Fixed
- Nested sub-bullets no longer count toward the caps. In `## Goal`, `## Core flows` / `## Public API` and `## Out of scope`, only TOP-LEVEL items are items — for the 1-3 caps, the minimums, the TODO-placeholder gate, the thin-item checks and the score. A deeper-indented bullet or numbered line is a sub-note of the item above it: ignored by counting, never an error, and a sub-note under a TODO item does not make that item filled. The top level is the smallest indentation among that section's list lines, so a list indented as a whole still works; 3 goals each with a sub-note now pass (they used to fail `goal: 5 bullets, max 3`) while 4 top-level goals still fail. One helper owns the rule — the parser's new `extractTopLevelListItems`, used by `sectionItems` and `filledItems` — and `parseSections` now keeps a section's first-line indentation instead of trimming it away. `tests/fixtures/pass-nested-subbullets.md` passes check 7/7 and scores 100.
- `template: none` (non-software) briefs no longer export as "build a prototype" prompts. `export --format prompt` and `--format issues` refuse with exit 1 and one line: `export: template none is a non-software brief; use --format prd or --format json` (with `--json`, `{ ok: false, error }` like other export failures). `--format prd` omits the Technical Architecture section and renumbers the following sections so the numbering has no gap; `--format json` is unchanged. SKILL.md now routes non-software ideas to `export --format prd`, and `/b2i-export` says prompt/issues refuse them.
- Grade words agree with the letters: A (≥90) EXCELLENT, B (≥80) GOOD, C and D (≥60) MODERATE, F (<60) HIGH RISK. A 75 used to print `Grade C - GOOD` (the word bands were 90/75/50 while the letters were 90/80/70/60); it now prints `Grade C - MODERATE`. Only the `grade` word changes — `letterGrade` and the score number do not.
- `b2i init` accepts `--force`, like spark and dump: the no-clobber refusal is now the same one-line `brief already exists at <path> (pass --force to overwrite it)` (it used to say "Remove it first or use a different --output path"), and the write goes through the same atomic `wx` path that also creates missing parent directories. `HELP`, the no-args usage line, SKILL.md and AGENTS.md document the flag.
- `handoff` destroyed the editable brief: after a successful handoff the source was unlinked and only the frontmatter-less `PROTOTYPE.md` remained, so the brief could no longer be checked, scored or refined. The brief is now MOVED into the project — a verbatim, byte-identical copy (frontmatter included) is written to `<dir>/brief.md` before the source is removed, for both targets. An existing `<dir>/brief.md` is never overwritten (the source stays where it is, the handoff still exits 0, and the output says so); a failed copy also leaves the source untouched. The success output replaces "(source brief moved)" with the real destination (`brief:   <dir>/brief.md (moved from ./brief.md)`), and the `--json` payload gains an additive `briefPath` field with the new location (or the untouched source path).

### Release review fixes
- PR review round: `dump` quotes the original transcript lines in `## Source`, so a hard-wrapped word ("…such as\nlike JSON", "Exports:\nlike CSV") is never stripped as filler, and a wrapped list item stays one Goal. Top-level list extraction skips fenced examples and empty `- ` rows and no longer overflows on huge lists. Only `TODO:` (or a bare `TODO`) is a placeholder, so "Todo list for a team" is real content. `score` scans only top-level Goal and flow items for rabbit holes, so a sub-note costs nothing. `export` attaches sub-notes to their parent item instead of listing them as items. `list` reads regular files only and keeps backslashes that are part of a POSIX file name. A file blocking the output folder is reported as such, not as "pass --force". `handoff` copies the exact bytes it validated, staged and hard-linked into place, so a failed write never leaves a partial `brief.md`. Where hard links are unsupported it copies instead and, since a copy is not atomic, keeps the source. It also keeps a source that changed mid-handoff or cannot be removed, and says so (`briefOutcome` in `--json`: `moved`, `copied`, `source-changed`, `exists`, `copy-failed`).
- `handoff` runs `npx @ahmed-3m/idea2prototype@1` (exported `I2P_PACKAGE`) instead of `@latest`. You still get new 1.x templates without a b2i release, but a breaking i2p 2.0 can no longer silently break every handoff. The offline retry command names the same spec.
- `handoff` no longer waits on the network for a brief it will refuse anyway. The live i2p template lookup (`npx … list --json`, up to the 45s timeout when cold or offline) now runs only when the brief is valid, or when its only errors are template-enum errors that a newer i2p might accept. A brief failing for any other reason, or `template: none`, returns right away.
- After an i2p handoff, the next-step line names `<dir>/AGENTS.md` only when the scaffold wrote one, and otherwise names `<dir>/PROTOTYPE.md`. The cli template on i2p 1.3.0 ships no AGENTS.md.
- `export --format prompt` carries `## Alternatives` as "Existing Alternatives (keep the stated difference; do not rebuild these)".
- `export --format prd` lists `## Invariants` and `TRUST:` security requirements under Functional Requirements. TRUST lines also stay under Assumptions & Risks, matching `json`. For `template: library`, Technical Architecture no longer suggests a JSON/SQLite store; it says pure functions over caller input instead.
- `dump`'s template guess recognises "just web", "web only", "web-only", "web version", "on the web" and "for the web". A bare "web" still guesses nothing.
- The `not-appplied` typo in the `handoff --target raw` dry-run output and `--json` introspection reason is now `not-applied`.
- `hosts/AGENTS.md` lists all eight commands, hands off into `./<slug>`, and points at the file the handoff output names. `.gitignore` covers local agent/tool state (`.claude/worktrees/`, `.claude/settings.local.json`, `.zcode/`, `.playwright-mcp/`).

## [v0.5.1] — 2026-10-23

### Fixed
- Live i2p introspection default timeout raised 15s → 45s: a cold `npx -y @ahmed-3m/idea2prototype@latest` fetch (notably on Windows) could exceed 15s and needlessly downgrade the first handoff to the pinned fallback (`B2I_INTROSPECT_TIMEOUT_MS` still overrides; offline DNS errors fail fast, unchanged).

## [v0.5.0] — 2026-10-23

### Added
- Prototype archetype catalog grew from 30 to 40 entries, adding: lockfile-diff, md-table-align, todo-collector, weekly-retro, tool-call-parser, context-budget, log-pruner, file-watch-trigger, http-bench-ping, and color-palette-lab.
- First-class programmatic API via package.json `exports` map and `main`: root import now resolves to the engine; `./parser`, `./sparks`, and `./constants` subpaths; `./skills/*` wildcard preserves deep imports; CI smoke now imports the installed package.
- Live idea2prototype template introspection in `b2i handoff`: queries `i2p list --json` before scaffolding to accept newly released templates without engine upgrades, while gracefully falling back to the pinned template set offline or on custom commands (`B2I_INTROSPECT_TIMEOUT_MS` knob for testing).
- Per-command help (`b2i <command> --help`, `b2i <command> -h`, and `b2i help <command>`) centrally intercepted in the router and backed by an exported `HELP` map.
- Optional `--template <t>` flag on `b2i dump` (validated against the template enum, default `none`; `library` template emits `## Public API`).

### Changed
- Engine module split: the spark catalog (`SPARK_CATEGORIES`, `SPARK_CATALOG`, `generateBriefFromSpark`) now lives in `skills/brainstorm2idea/scripts/sparks.mjs` and the shared schema/template constants in `scripts/constants.mjs`; the engine imports and re-exports both, so every deep-import consumer sees the identical export surface. The tarball smoke test asserts the new modules ship in the published package.
- Two-product smell detection: advisory soft warning in `validateBrief` and tip in `scoreBrief` when a Goal bullet or `distilled` one-liner joins two deliverables, with zero scoring deductions.
- Docs alignment: clarified exit code in SKILL.md for `score` on briefs failing the 7 checks, documented non-software `template: none` flow, and added empty-directory guidance to handoff.

### Fixed
- `handoff` and `check` treated `-h` as an argument (directory or file path) instead of displaying help.

## [v0.4.3] — 2026-10-22

### Added
- Claude Code plugin manifest (`.claude-plugin/plugin.json`) and a single-plugin marketplace (`.claude-plugin/marketplace.json`): `/plugin marketplace add ahmed-3m/brainstorm2idea`, then `/plugin install brainstorm2idea@brainstorm2idea`. The consistency suite pins both versions to the engine's.
- `spark --seed … --output` and `dump --output` take `--force` to overwrite an existing brief.
- `parseSections` also returns `duplicates`: the headings that appear more than once.

### Changed
- `spark --seed … --output` and `dump --output` refuse to overwrite an existing brief, as `init` already did, using an exclusive create, so concurrent runs can't both pass the check. Pass `--force` to overwrite.
- The host guides moved from `agents/` to `hosts/` (`hosts/AGENTS.md`, `hosts/CLAUDE.md`). Claude Code loads `agents/` as subagents, so the guides showed up as junk agents named AGENTS and CLAUDE. The npm tarball now also ships `.claude-plugin/` and `.zcode-plugin/`.

### Fixed
- `check` fails a brief with a duplicated Goal, Core flows / Public API or Out of scope section and names it. Before, the last copy silently won. Other duplicated sections are a warning, and the last copy is the one used whatever its case (`## Notes` then `## notes` used to keep the first). A brief with both `## Core flows` and `## Public API` also fails, since consumers read only one of them.
- Frontmatter after leading blank lines: `check` now says it must start on line 1 (it reported schema, template and distilled as missing), and `check --fix` removes the blank lines.
- `score` recognised a library brief's `## Public API` only with that exact casing.
- Windows: `handoff --i2p <path to a .cmd or .bat>` failed with `EINVAL`. It now runs through the same escaped `cmd.exe` command line as the npx fallback, with the program path escaped too. That line is passed as one string, which also silences Node 24's DEP0190 warning.
- `handoff` (i2p target) failed on a brief that passes `check` when its title or `distilled` contained `"` or `\`: i2p rejects those in `--name`/`--idea`. They are now passed to i2p as `'` and `/`. Found by the A/B efficacy eval.
- The test suite failed when `FORCE_COLOR` was set in the environment.
- **The npm-installed `b2i` was a silent no-op on Linux/macOS.** npm links the bin as a bare `b2i` symlink, so the engine's `argv[1].endsWith('b2i.mjs')` guard never fired: `npx @ahmed-3m/brainstorm2idea …` and global installs printed nothing and exited 0 — including `check` on an invalid brief. `bin/b2i.mjs` now calls `main()` explicitly and the engine compares real paths. A CI step runs the npm-linked bin.
- `handoff --target raw` dropped Goal/Core flows/Out of scope when headings were not Title-cased (which `check` accepts), wrote a hollow `PROTOTYPE.md`, then deleted the brief. Sections are now matched case-insensitively, and an existing `PROTOTYPE.md` is never overwritten.
- `handoff` rejects an unknown `--target` instead of silently running i2p.
- The i2p merge expanded `$&`, `$$` and similar sequences in brief text (String.replace patterns) into `PROTOTYPE.md`.
- Filesystem errors (a directory as the brief, a missing `--output` parent, a read-only brief under `--fix`) printed a Node stack trace; they now print a one-line FAIL (or `{ok:false}` under `--json`) and exit 1.
- `spark --seed`, `dump` and `init` with `--output <existing dir>` write `<dir>/brief.md` instead of crashing.
- `score --json` exited 0 on an invalid brief.
- `score` reported OAuth or a payment gateway used in Core flows as "Mitigated" when a related term appeared in Out of scope (a 100/100 for a brief that builds the rabbit hole).
- Parser: `export` dropped `+` bullets and treated prose containing "2. " as a list item; a `## Goal` inside a fenced code block counted as the Goal section; a quoted frontmatter value was cut at its first interior quote; `distilled` length counted UTF-16 units, so 101 emoji failed the 200-char limit.
- Windows: the npx fallback in `handoff` passed arguments to `cmd.exe` unquoted.
- `/b2i-export` frontmatter was invalid YAML (`argument-hint: [--format a|b]`), so Claude Code dropped its description and hint. Command docs now use `b2i` consistently (defined in SKILL.md as shorthand for the bundled script), and `/b2i-dump` and SKILL.md now agree with the scorer that grade B means ≥ 80 (SKILL.md said 70).
- The consistency suite's opportunistic marketplace check read `../marketplace.json` — a file outside the repo that only exists on some dev machines (stale versions there failed the suite locally while CI stayed green). Removed: the in-repo `.claude-plugin/marketplace.json` assertions added above are the authoritative guard.

## [v0.4.2] — 2026-10-22

### Added
- Six new `b2i spark` archetypes (24 → 30), covering the most requested starter shapes: `link-grabber` (browser extension), `csv-cleaner`, `flashcard-forge`, `discord-standup` (chat bot worker), `site-diff-scraper`, and `terminal-snake`. All pass `b2i check` 7/7 and score 100/100; the `b2i-brief@1` template set (`web|api|cli|worker|library|none`) is unchanged — it stays coupled to the `i2p new` contract.
- `b2i check [brief] --fix` — mechanical auto-repair for failing briefs, rewritten in place (file paths only): re-quotes frontmatter `schema`/`template`/`distilled` values that truncate on read-back (interior quotes, unquoted `#`), heals a missing/empty `schema:` key, and normalizes trailing whitespace/final newline while preserving CRLF. Never invents content; reports applied fixes (max 3 shown) and re-validates.
- `b2i score --json` now includes a structured `categories` object — per-category sub-scores with maxima and the evidence behind each (`outOfScopeBullets`, detected rabbit holes with fixes, mitigated labels, `risksTagged`/`notesLean`/`templateMismatch`). The existing `breakdown` field is unchanged.
- `fixBrief` engine export for programmatic consumers.
- `i2p-contract` CI job: seeds a real brief and feeds `b2i handoff` output into the **published** `@ahmed-3m/idea2prototype@latest` on every push/PR plus a weekly schedule, so cross-repo interface drift fails CI instead of user terminals. Guarded by the consistency suite.
- Issue templates (bug report, feature request, spark archetype proposal), a PR template carrying the zero-dependency checklist, and a `dependabot.yml` keeping the SHA-pinned GitHub Actions current.

### Changed
- The npmjs publish job now emits npm provenance attestations (`id-token: write` + `npm publish --provenance`), so releases from v0.4.2 onward carry the "Verified" provenance link on npmjs.org.

## [v0.4.1] — 2026-10-21

### Added
- `b2i dump [file|-] [--output <path>] [--json]` — mechanical de-noiser for raw voice transcripts and brain dumps: strips conversational filler, extracts the first substantive sentence as `distilled`, and emits a `template: none` TODO draft brief.
- `b2i init <name> [--template web|api|cli|worker|library|none] [--output <path>] [--json]` — scaffold a schema-valid starter brief with TODO sections for humans working outside an agent; refuses to overwrite an existing `brief.md`.
- `skills/brainstorm2idea/scripts/parser.mjs` — reusable parser module (`parseFrontmatter`, `parseSections`, `extractListItems`, `readBriefFile`, `quoteFrontmatterValue`, `sanitizeInlineText`) extracted from the engine for external consumers; the engine re-exports it for backward compatibility.
- `CLI_COMMANDS` export — single source of truth for the CLI router surface, asserted against `SKILL.md` and `AGENTS.md` by the consistency test suite.

### Changed
- Rabbit-hole detection patterns in `b2i score` now match the documented README set: broadened auth (any `auth`/`authentication`/`authorization`, plus OAuth/OIDC/SAML/SSO) and payment (generic `payment`) patterns; added multi-tenancy, native/mobile app (iOS/Android), and real-time video/audio (live stream, video call) patterns.
- README redesigned: SVG hero with real terminal proof, workflow diagram, badges, and restructured story.
- `b2i init --template library` now emits the `## Public API` section (matching `b2i spark` and the library template contract) instead of `## Core flows`, which previously triggered a spurious alignment penalty and notice in `b2i score`.
- `b2i init` and `b2i dump` are now documented in the `SKILL.md` and `AGENTS.md` command lists.

### Fixed
- `b2i init` and `b2i dump` no longer truncate the `distilled` value when the input contains a double quote — the frontmatter parser stops at the first interior quote, so values are now escaped before interpolation.
- `b2i dump` no longer discards an entire line that merely *starts* with conversational filler; the filler prefix is stripped and the remainder of the line is preserved.
- `b2i init` no longer rewrites quotes in the project name shown in the `# Title` heading — headings are parsed verbatim, so only the frontmatter value is quote-escaped.
- `b2i init` now rejects a whitespace-only name and self-verifies the generated brief against the 7 check rules before writing it, so it can no longer report success for a brief that fails `b2i check`.
- `b2i dump` now preserves blank lines between ideas instead of discarding them.

## [v0.4.0] — 2026-10-20

### Added
- `b2i export [brief|-] [--format prompt|issues|prd|json] [--output <path>] [--json]` — export approved briefs to Agent Kickoff Prompt, GitHub Task Checklist, One-page PRD, or machine-readable JSON.
- `/b2i-export` slash command skill instruction.
- Pure Node.js zero-dependency ANSI terminal styling (`c.green`, `c.red`, `c.yellow`, `c.cyan`, `c.bold`) respecting `NO_COLOR`, `FORCE_COLOR`, and `isTTY`.
- Automated benchmark test suite (`tests/benchmarks.test.mjs`) executing all 5 canonical scenarios from `benchmarks/specs.md` (PlantPulse, PawsOnDemand, CollabMark, kv-log-parse, Kreuzberg Book Swap Cafe).
- Rabbit-hole patterns for full-text search (Elasticsearch, fuzzy/semantic search).

### Changed
- `bin/b2i.mjs` entry point now loads engine from `skills/brainstorm2idea/scripts/` (single source of truth shared with agent plugins).

## [v0.3.0] — 2026-10-20

### Added
- `b2i spark [category] [--seed <id>] [--output <path>] [--json]` — 24 curated prototype archetypes across devtools, productivity, local-ai, automation, cli, and web.
- `/b2i-spark` slash command skill instruction for blank-canvas developers.
- Stdin piping support: `b2i check -` and `b2i score -`.
- Windows Notepad UTF-8 BOM (`\uFEFF`) and CRLF resilience.
- Heading trailing colon normalization (`## Goal:` → `Goal`).
- Bullet style flexibility (`+`, `*`, `-`) and flow numbering variants (`1)`, `1.`).
- Directory name security: Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`) and illegal filesystem character protections in `b2i handoff`.
- Comprehensive stress test suite (`tests/stress.test.mjs`).

## [v0.2.0] — 2026-10-20

### Added
- `b2i score [brief|-] [--json]` — 0–100 Doability & Rabbit-Hole detector with letter grades (A–F) and pattern quarantine.
- `b2i handoff --target raw` — zero-dependency markdown brief scaffolding for non-JS / polyglot stacks (Python, Go, Rust, etc.).
- `/b2i-dump` slash command skill instruction — voice memo / raw stream-of-consciousness fast de-noiser protocol.
- Pre-registered ideation benchmarks (`benchmarks/specs.md`).
- Interactive modal questions via `ask_question` in agent environments.

## [v0.1.0] — 2026-10-20

### Added
- Schema contract `b2i-brief@1`.
- 7 hard lint checks (`b2i check`): schema, name, template, goal, flows, out-of-scope, distilled.
- Deterministic shell-safe scaffolding handoff into `idea2prototype` (`b2i handoff`).
- Token-budgeted dialogue protocol (`skills/brainstorm2idea/SKILL.md`).
- `b2i list [--json]` — print schema version and supported templates.
- Zero npm dependencies; pure Node.js (`node:fs`, `node:path`, `node:child_process`, `node:test`).

[unreleased]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.6.0...HEAD
[v0.6.0]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.5.1...v0.6.0
[v0.5.1]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.5.0...v0.5.1
[v0.5.0]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.4.3...v0.5.0
[v0.4.3]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.4.2...v0.4.3
[v0.4.2]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.4.1...v0.4.2
[v0.4.1]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.4.0...v0.4.1
[v0.4.0]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.3.0...v0.4.0
[v0.3.0]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.2.0...v0.3.0
[v0.2.0]: https://github.com/ahmed-3m/brainstorm2idea/compare/v0.1.0...v0.2.0
[v0.1.0]: https://github.com/ahmed-3m/brainstorm2idea/releases/tag/v0.1.0
