# Artifact Traceability

## Purpose

Define the minimum durable artifact chain that keeps product intent, cross-repository design, repository implementation details, and executable tasks connected without creating unnecessary process layers.

## Canonical chain

`Requirement → Feature Design / ADRs → Repository Implementation Specification → Task`

| Artifact | Answers | Scope | Authority |
|---|---|---|---|
| Requirement (`FR-NNN`, `NFR-NNN`) | What problem and outcome must be addressed? | Product/system-wide | Approved product intent and acceptance |
| Feature Design (`FEAT-NNN`) | How should the feature work across the system? | Feature-wide, cross-repository | Approved solution direction and contracts |
| ADR (`ADR-NNN`) | Which material architectural trade-off was chosen and why? | Decision-specific | Accepted decision record |
| Implementation Spec (`IMPL-FEAT-NNN-REPO`) | How does one repository implement its part? | One repository and feature | Approved repo-local realization of the design |
| Task (`TASK-NNN`) | What independently acceptable unit will be executed? | One deliverable / repository write scope | Approved execution scope and AC |

The Feature Manifest (`feature.yaml`) is the index for this chain. It contains IDs and paths, not copies of source documents.

## Minimum artifact policy

- A small, fully specified bug fix may use a task and direct requirement/source references only.
- Use a Feature Manifest and Feature Design when work has multiple tasks, material design choices, cross-repository behavior, or a need for durable feature-level traceability.
- Use one Implementation Specification for each participating repository when repo-specific implementation decisions, boundaries, or validation need to be explicit. Do not create one per module or task.
- Create ADRs only for material decisions with meaningful alternatives, consequences, or future migration implications.
- Tasks remain the execution units. Do not introduce an additional mandatory Epic/Story layer.

## External work tracking

GitHub Issues may be used to track intake, discussion, and delivery state, but they are not part of the canonical artifact chain and do not replace any framework artifact. For feature-level work, record optional issue references in `feature.tracking.github` as defined by `specifications/schemas/feature.schema.json`. A feature may reference one primary issue plus related or follow-up issues. For a small task that does not need a Feature Manifest, reference the issue URL/number in task context and delivery metadata instead of creating extra artifacts. Keep approved requirements, design decisions, task scope, and acceptance criteria in their canonical framework artifacts. See [GitHub Issue Integration](github-issue-integration.md) for intake, synchronization, permissions, conflict handling, and closure.

### Stage-independent external references

External resources may be cited at any stage as provider-neutral observations (`specifications/schemas/external-reference.schema.json`) and linked to artifacts with many-to-many relationship semantics `source`, `context`, or `evidence` — one issue can be cited by many artifacts and one artifact can cite many references. References do not transfer authority to their source; they are untrusted information. Only explicitly observed and explicitly linked references are revision-tracked and participate in planning basis and drift detection; pre-existing tracking metadata (`feature.tracking.github`, issue trailers on commits/PRs) remains valid bookkeeping without being silently observed. See [Artifact-first Planning](artifact-first-planning.md) for the contract, planning operations, and approval rules.

## Identity and links

Recommended IDs:
- Requirements: `FR-NNN`, `NFR-NNN`
- Feature: `FEAT-NNN`
- Decision: `ADR-NNN`
- Repository implementation spec: `IMPL-FEAT-NNN-REPO` (for example `IMPL-FEAT-012-BE`)
- Task: `TASK-NNN`
- Acceptance criterion: `AC-NNN`

Paths are repository-relative and must be resolvable from the project workspace. IDs are stable across moves; update paths in the manifest when files move. A task should reference the smallest relevant set of source artifacts, not every document in the feature.

## Change and impact control

1. Every approved source artifact has a version or Git revision that can be resolved.
2. A change to an approved requirement, design contract, ADR, or implementation specification is proposed explicitly; agents do not silently rewrite approved sources.
3. Before continuing affected work, identify downstream artifacts and tasks using the manifest and references.
4. Classify impact: no downstream impact, documentation/context refresh, implementation-spec update, task/AC update, or requirement/design re-approval.
5. If scope, externally observable behavior, contract, or acceptance changes, pause affected tasks and request human approval. Update dependent artifacts and task specs only after approval.
6. Recompile context packages for affected tasks. Preserve previous attempts and evidence against the source versions they used.
7. Record superseded paths/versions rather than deleting historical decision context.

## Consistency checks

Before task dispatch, verify:
- Every feature requirement reference resolves to an existing requirement.
- The feature design is approved before implementation tasks are marked ready.
- Every referenced ADR exists and its status is clear; rejected/superseded decisions are not treated as current constraints.
- Every implementation spec identifies its owning repository and references the feature design/requirements it realizes.
- Every feature task references its owning repository, relevant requirement(s), and implementation spec or explicitly records why one is unnecessary.
- Task ACs are observable and do not contradict their source requirements/design.
- No unresolved conflict exists between global contracts and repository-specific details.

## Ownership and approval

Humans own requirement intent, approved feature direction, material architectural decisions, and approval of material scope/contract changes. Planning agents may draft and cross-link artifacts. Executors may propose changes and report inconsistencies, but must stop at the boundary rather than silently editing approved upstream sources.
