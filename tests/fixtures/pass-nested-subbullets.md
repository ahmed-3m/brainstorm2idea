---
schema: b2i-brief@1
template: web
distilled: Local notes page where indented sub-bullets are notes, not extra goals
---
# Nested Notes

## Goal
- Save notes with a title and body
  - the header shows a running total
- Search notes by keyword
  - matches titles and bodies
- Pin one note to the top
  - only one note pinned at a time

## Core flows
1. Add note: user types a title and body
   - the total count in the header increases
2. Search notes: user filters by keyword
   - the list narrows as the user types

## Out of scope
- User accounts or authentication
- Cloud backup of notes

## Risks & assumptions
- ASSUMPTION: browser local storage is sufficient for the notes
