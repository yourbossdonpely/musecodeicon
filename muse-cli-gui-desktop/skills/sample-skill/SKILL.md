---
name: sample-skill
description: Use when the user asks for a sample skill, a skill template, or how a MuseCodeIcon SKILL.md should be structured; a tiny reusable workflow reference.
---

# Sample Skill

This is a minimal project skill. It exists as a reference for how a skill is
structured and as a tiny reusable workflow the assistant can apply when the
user asks for a skill example.

## When To Use

- Use when the user asks for a sample skill or skill template.
- Use when demonstrating the required `SKILL.md` frontmatter and body format.
- Do not use for unrelated coding tasks just because a skill exists.

## Workflow

- Confirm the specific outcome the user wants if the request is ambiguous.
- Inspect the relevant files before changing anything.
- Make the smallest correct change.
- Verify the result with a focused read, typecheck, test, or other lightweight
  check when available.
- Summarize the changed files and any required restart or reload step.
