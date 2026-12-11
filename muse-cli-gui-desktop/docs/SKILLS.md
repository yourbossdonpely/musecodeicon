# Project skills

Skills are reusable workflow instructions the assistant applies to matching
prompts. One skill is one folder with a `SKILL.md` file:

```
my-skill/
  SKILL.md          # required: frontmatter + instructions
  references/       # optional: extra reading the skill points at
```

## Format

`SKILL.md` starts with frontmatter, then markdown instructions:

```markdown
---
name: my-skill
description: One line saying when this applies; the router matches on it.
---

# My Skill

## When To Use

- The situations that call for this skill.
- And the ones that do not.

## Workflow

- The steps to follow, in order.
```

Rules the app enforces:

- `name` is required and namespaced per folder; missing names fall back to the
  folder name, and collisions keep the first folder's entry.
- `description` drives matching alongside the name; one plain sentence works
  best. Missing descriptions fall back to the first sentence of the body.
- The body is capped (1 MB per file); dot-folders are never scanned.

See `skills/sample-skill/SKILL.md` for a complete example.

## Where skills live

The server scans, in order:

1. Kept skill folders, managed in Settings → Skills.
2. The shared agents folder (`~/.agents/skills`).
3. Remote skill feeds (Settings → Skills): versioned `index.json` feeds pulled
   into a local cache. Feed skills are marked remote and need one explicit
   approval before they ever apply.

`muse` never sees these files, so the app inlines the matched skill's body
into the outgoing prompt itself.

## How matching works

- Auto-apply matches skill **names** only: the prompt must name the skill (or a
  close phrase of it). Descriptions never trigger application on their own — a
  prompt sharing a few descriptive words is usually coincidence.
- Every send also carries a short ranked list of candidate skills by name and
  description overlap, so near-misses stay visible and the user can invoke one
  by name next send. Only the first send of a thread carries the full list;
  later sends carry added/removed/changed lines.
- A skill whose content changed since approval needs re-approval; remote skills
  need approval on first sight too. Approvals live in Settings state, keyed by
  skill id to a content hash.
- **Per-session allowlist:** ticking a skill's check in the skills strip decides
  what this thread may use — auto-matching, the library list on each send, and
  the composer's `/` menu only offer allowed skills. Unticking the first one
  starts from the loaded catalog; "Use all skills" clears the restriction back
  to unrestricted. The choice is stored per session (`/api/skills/session`), so
  one thread can be docker-only while the next uses everything. Explicitly
  typing `/skill <name>` always works: naming a skill is the user's own choice,
  never filtered.
