---
id: skill-selection
version: 1.0.0
category: core
purpose: Select and compose the smallest sufficient set of canonical skills for the current task phase.
triggers: [all-framework-managed-work]
exclusions: []
prerequisites: [skill:framework-operating-contract]
outputs: [selected-skill-manifest]
conflicts: []
context:
  priority: always
  estimated_tokens: 1000
sources:
  - framework: specifications/architecture/skill-selection.md
---

# Skill Selection

1. Read the approved task or current request; identify lifecycle phase, task type, affected surfaces, risk, and outputs.
2. Match registry triggers and exclusions. Prefer canonical skills over upstream source instructions.
3. Add declared prerequisites only. Do not load unrelated skills because they are available.
4. Resolve conflicts using framework authority and declared precedence. Ask the human when a material conflict cannot be resolved.
5. Check whether required tools are installed, connected, permitted, and suitable. Skills do not grant tool access.
6. Load the minimum relevant skill bodies within the context budget. Retrieve long references only when needed.
7. Record skill IDs, versions, selection reasons, and provenance in the attempt manifest.
8. Reassess when lifecycle phase or task scope changes. Remove skills no longer relevant.

Never require a user-facing slash command when a matching canonical skill can be selected from context. User-invoked commands may be accepted as explicit intent, but do not bypass framework gates.
