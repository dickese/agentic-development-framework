# Skill Selection and Composition

## Pipeline
1. Classify approved work: task type, lifecycle phase, affected surfaces, risk, and expected deliverables.
2. Match triggers and exclusions.
3. Resolve prerequisites.
4. Resolve conflicts using framework authority and explicit precedence. Ask the human if a material conflict remains.
5. Check required tools, MCP servers, runtimes, and project assets actually exist and are authorized.
6. Budget context: core contract first, then the smallest relevant skill set, then targeted references.
7. Compile a package with skill IDs, versions, reasons, dependencies, provenance, and omitted-skill rationale.
8. Re-evaluate on phase change; do not carry every prior skill forward.

## Always-on set
Keep always-on context minimal: framework operating contract, skill selection, and context engineering. Do not always load brainstorming, TDD, UI/UX, debugging, security, or review skills.

## Trigger examples
| Situation | Canonical skills |
|---|---|
| Ambiguous product or feature request | requirement-discovery; brainstorming |
| Human asks to explore alternatives | brainstorming; technical-research when evidence is needed |
| Approved direction needs durable decision | solution-design; framework artifact contract |
| Approved solution needs execution graph | task-planning; dependency-analysis |
| Implementation changes behavior | incremental-implementation; TDD where suitable |
| Existing failure or regression | systematic-debugging; TDD for regression protection |
| UI/UX work | frontend-engineering; UI/UX-design; design-system as relevant |
| Review or acceptance | code-review; risk-based-verification |
| Auth, privacy, secrets, or trust boundaries | security-review |
| Cross-module change or unclear blast radius | codebase-understanding; CodeGraph if installed and useful |

## Conflict handling
- Framework task granularity overrides upstream preferences for atomic microtasks.
- Framework templates override upstream artifact formats.
- Human approval gates override automatic planning or dispatch commands.
- Framework orchestration overrides upstream subagent/task orchestration.
- Project constraints override generic implementation advice unless they conflict with higher-level framework policy.
- TDD is selected according to change type and testability, not forced for docs-only or pure visual tasks.
- Minimality must not remove validation, security controls, accessibility, error handling, or acceptance criteria.

## Context budget
Use compact, standard, or extended profiles from context-engineering.md. Select fewer skills when content overlaps. Prefer one canonical skill with links to supporting methods over loading near-duplicates. Budget overflow requires pruning or targeted retrieval, never silently dropping P0 constraints.
