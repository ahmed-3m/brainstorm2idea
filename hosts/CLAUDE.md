# Claude Code Guide — brainstorm2idea

When brainstorming a new project, feature, or prototype:
1. Use the `/b2i` command or load the `brainstorm2idea` skill.
2. Ask 3–5 adaptive questions; do not exceed 8.
3. Formulate the draft brief following `b2i-brief@1` schema. Name the 2–3 nearest existing tools in `## Alternatives` (`- <Name>: <what it does>. Differs by: <how this differs>`). When scope merges, deploys, holds credentials, runs code, or involves an agent, webhook, CI or payment, add `TRUST:` lines in `## Risks & assumptions` (who acts with which credential on what untrusted input); never scope out a safety control such as sandboxing.
4. With the draft, give 2–3 concrete, prioritized efficiency recommendations (mark one `(Recommended)`): reuse or integrate the nearest existing tool instead of rebuilding it, the smallest stack or template, the one scope cut that saves the most, the fastest demo path, the cheapest first test.
5. Get human approval in chat before writing `brief.md`.
6. Run `b2i check` and `b2i score` via the bundled script or `npx @ahmed-3m/brainstorm2idea check` and `npx @ahmed-3m/brainstorm2idea score`.
7. Recommend — never require — a next step and let the user choose: `(Recommended)` `b2i handoff ./<slug>` (a fresh subdirectory, never `.`) to scaffold with [idea2prototype](https://github.com/ahmed-3m/idea2prototype), which gives the agent a runnable project with `PROTOTYPE.md` (plus `AGENTS.md` when the template ships one) to build from; or `--target raw` (zero-dep `PROTOTYPE.md`), `b2i export`, or stop at the brief. If they hand off, read the file the handoff output names (`AGENTS.md` when present, else `PROTOTYPE.md`).
