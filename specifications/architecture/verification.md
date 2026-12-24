# Risk-Based Verification

## Risk model

Assess impact, probability, and uncertainty. A simple heuristic is \`risk = impact × probability × uncertainty\`; use calibrated ordinal scales rather than pretending the score is a precise probability.

Consider data integrity, security, user impact, blast radius, reversibility, external integrations, and uncertainty.

## Verification tiers

| Tier | Typical checks |
|---|---|
| Low | Scope check, relevant lint/build, focused test; visual check only if UI changed |
| Medium | Unit tests, acceptance checks, relevant integration tests, review as appropriate |
| High | Unit/integration/regression tests, independent review, security or visual checks when relevant |
| Critical | All applicable automated checks, independent review, security review, explicit human approval before release or irreversible action |

## Evidence

Evidence may include test reports, command and exit status, changed-file summary, screenshots, recordings, review findings, and artifact references. Record tool/runtime identity and commit/workspace where practical. For Git delivery, preserve the task commit SHA, reviewed diff, integration source/target SHAs, PR checks, and merge result. For worktree cleanup, preserve the pre-removal status and cleanup audit record.

## Independence

An implementing agent cannot approve its own work solely by assertion. Use deterministic automated checks or an independent reviewer for material risk. Human acceptance is required where task policy or impact warrants it.

## Visual verification

Run visual checks when UI behavior or appearance changed, or when acceptance criteria require it, and when a design reference or preview environment exists. Compare against the intended design and record discrepancies; do not create screenshots as ceremony.

## Acceptance

See [Execution Governance](execution-governance.md) for enforcement at the acceptance boundary.

A successful workflow run is not task completion. Transition to \`done\` only when required acceptance criteria are met and the required approval is recorded. A task may be accepted after its task-level checks and review pass; it does not need to wait for the parent feature PR to merge unless its acceptance policy explicitly requires release integration. Failed checks return the task to a bounded refinement step or a new attempt.
