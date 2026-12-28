---
id: visual-verification
version: 1.0.0
category: quality
purpose: Verify changed user interfaces against approved visual and interaction acceptance criteria.
description: "Verify changed user interfaces against approved visual and interaction acceptance criteria with visual evidence."
triggers: [ui-changed, visual-acceptance-criteria, visual-regression-review]
exclusions: [backend-only, no-visible-ui-change]
prerequisites: [condition:approved-task]
capabilities:
  - id: repository.workspace.inspect
    kind: Required
    operations: [inspect]
  - id: shell.process.execute
    kind: Required
    operations: [execute]
  - id: build.test.run
    kind: Required
    operations: [run_check]
  - id: application.lifecycle.start
    kind: Required
    operations: [start]
  - id: application.lifecycle.readiness
    kind: Required
    operations: [wait_ready]
  - id: browser.ui.verify
    kind: Conditional
    condition: ui-changed
    operations: [capture_screenshot, inspect]
  - id: browser.session.capture_screenshot
    kind: Alternative
    operations: [capture_screenshot]
  - id: evidence.collect
    kind: Required
    operations: [collect]
outputs: [visual-evidence, ui-findings]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1100
sources:
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [browser-testing-with-devtools, frontend-quality-gates]
  - repo: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
    concepts: [visual-design-checklists]
---

# Visual Verification

1. Confirm which screens, routes, states, viewports, and interactions are in approved scope.
2. Run the application using the project's documented workflow and representative data.
3. Inspect initial, loading, empty, success, error, disabled, and responsive states relevant to the change.
4. Compare implementation with approved design references, tokens, and acceptance criteria.
5. Check layout overflow, hierarchy, typography, spacing, contrast, focus, and interaction feedback.
6. Capture reproducible evidence (route, viewport/device, state, and screenshot/reference).
7. Report deviations and distinguish visual defects from unapproved design preferences.

## Guardrails
Do not run visual QA for backend-only work unless acceptance requires it. Do not claim pixel-perfect equivalence without a defined reference and comparable environment.

## Capability use, evidence, and failure handling

- Check availability before relying on a capability (spec §8.1): a provider descriptor with status `declared` is not proof it works in this environment. Managed agents have no shell access; `shell.process.execute`/`build.test.run`/`application.lifecycle.*`/`browser.ui.verify` run operator-side via the engineering profile (see the OpenCode adapter README). `browser.ui.verify` depends on the project's capture script named in that profile.
- If a required capability is `unavailable` or a readiness/capture operation `timed_out`, surface that explicitly and stop or escalate — never silently downgrade verification, and never proceed to browser verification as if healthy when startup/readiness failed. A process merely starting is not readiness.
- Keep operation status separate from domain outcome: a check that ran and exited non-zero is a domain failure to repair and re-run, not a provider failure.
- Evidence (§9.3, §9.2): collect the readiness result and base URL, viewport (and tool/browser version when known), scenario steps and outcome, screenshot(s) with hashes, console errors and failed network requests, concise findings and unresolved issues, plus provenance (task, attempt, environment, tested source commit, correlation ID) from the operation-result JSON under `execution-history/`. A screenshot alone is not proof of correctness — pair it with assertions/console/network findings and build/test outcomes. If source changes after a check, re-run it; the old result does not prove the new revision.
