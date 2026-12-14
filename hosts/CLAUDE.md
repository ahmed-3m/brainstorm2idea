# Claude Code Guide — brainstorm2idea

When brainstorming a new project, feature, or prototype:
1. Use the `/b2i` command or load the `brainstorm2idea` skill.
2. Ask 3–5 adaptive questions; do not exceed 8.
3. Formulate the draft brief following `b2i-brief@1` schema. Name the 2–3 nearest existing tools in `## Alternatives` (`- <Name>: <what it does>. Differs by: <how this differs>`). When scope merges, deploys, holds credentials, runs code, or involves an agent, webhook, CI or payment, add `TRUST:` lines in `## Risks & assumptions` (who acts with which credential on what untrusted input); never scope out a safety control such as sandboxing.
4. Get human approval in chat before writing `brief.md`.
   At every choice, lead with one `(Recommended)` option and a one-line why, picked for the cheapest path to a working prototype (reuse before build, cut rabbit holes, smallest stack, first test before more flows).
5. Run `b2i check` via the bundled script or `npx @ahmed-3m/brainstorm2idea check`, then `b2i score`; relay its `Next:` line and fix what it names first.
6. When `Next:` names a handoff, recommend [idea2prototype](https://github.com/ahmed-3m/idea2prototype) as the next step, then on the user's go-ahead run `b2i handoff ./<slug>` (a fresh subdirectory, never `.`) to scaffold via `idea2prototype`, then read the file the handoff output names.
