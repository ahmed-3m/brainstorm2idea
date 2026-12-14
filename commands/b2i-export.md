---
description: Export a prototype brief into an Agent Kickoff Prompt, GitHub Task Checklist, or One-page PRD (Brainstorm2Idea)
argument-hint: "[--format prompt|issues|prd|json] [--output <path>]"
---

Export the approved prototype brief (`b2i-brief@1`) into downstream development artifacts.

0. Check if `brief.md` exists in the current directory (or prompt the user for brief location).
1. Validate the brief using `b2i check`. If invalid, report the issues before exporting.
2. If no format argument is specified in "$ARGUMENTS", ask the user which export artifact they need:
   - **Agent Kickoff Prompt (Recommended):** Tailored system prompt ready to paste into Claude, Cursor, Copilot, ChatGPT, or Antigravity to build Flow 1. `## Invariants` become hard constraints and `TRUST:` lines become security requirements.
   - **GitHub Task Checklist:** Structured Markdown issue checklist with Phase 1 (Scaffolding), Phase 2 (Core Flows), and Phase 3 (Scope Guard & Acceptance Criteria).
   - **One-Page PRD:** Formal Product Requirements Document with Executive Summary, Non-Goals, Technical Architecture, and Alternatives (prior art).
   - **Raw JSON:** Machine-readable payload with parsed fields (including `alternatives`, `invariants`, `trust`), the 0–100 doability score, and the `judgment` verdicts.

   A non-software brief (`template: none`) only exports as PRD or JSON: `--format prompt` and `--format issues` refuse it (the PRD there omits the Technical Architecture section), so pick the PRD by default for those.
3. Execute the export command:
   ```bash
   b2i export brief.md --format <prompt|issues|prd|json>
   ```
4. If the user specifies `--output <file>`, save to that file; otherwise output the formatted Markdown in chat so the user can copy it immediately.
