---
description: De-noise raw brain dumps or transcripts into a prototype brief (Brainstorm2Idea)
argument-hint: <messy voice transcript, notes, or chat dump>
---

Turn the unformed or conversational dump "$ARGUMENTS" into a machine-linted prototype brief (`b2i-brief@1`) using the `brainstorm2idea` skill.

0. Check if `brief.md` already exists; ask to resume or replace.
1. Run the **Dump De-noiser Pass**:
   - Strip conversational filler, logistics, and secondary tangents.
   - Extract the 1-sentence essence into `distilled` (≤ 200 chars).
   - Isolate the smallest demoable slice into 1–3 Core flows.
   - Convert all non-demoable features into `## Out of scope`.
   - Surface implicit assumptions into `ASSUMPTION:` lines.
   - If scope merges, deploys, holds credentials, runs code, or involves an agent, webhook, CI or payment, add `TRUST:` lines (who acts with which credential, what untrusted input reaches it); keep safety controls such as sandboxing out of `## Out of scope`.
   - Fast path: `b2i dump <file|->` performs the mechanical de-noise — reflows hard-wrapped text, strips filler, classifies sentences into `## Goal` bullets and `## Out of scope` (deferred "maybe/eventually" ideas and rabbit holes), guesses the template when not given, extracts `distilled`, and keeps the full transcript under `## Source` — and emits a TODO draft brief (including an empty `## Alternatives`, plus `## Invariants` for `api`/`worker`) that fails `b2i check` until every `TODO:` in the required sections (Goal, Core flows, Out of scope) is filled in; you still own the judgment calls: flow slicing, reviewing the inferred scope triage, and naming the nearest existing tools.
2. Fill every required `TODO:` (Goal, Core flows and Out of scope can all be TODO for a short transcript), run `b2i check -` until it passes, then `b2i score -` to verify doability (≥ B, i.e. ≥ 80/100).
3. Present the draft brief for explicit human approval.
4. On approval, write `brief.md`, verify with `b2i check`, give 2–3 efficiency recommendations, and recommend — never require — a next step: `(Recommended)` `b2i handoff ./<slug>` via [idea2prototype](https://github.com/ahmed-3m/idea2prototype), `--target raw`, `b2i export`, or stop at the brief.
