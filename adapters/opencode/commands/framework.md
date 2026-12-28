---
description: Start, inspect, recover, or resume the dedicated Framework Orchestrator
---

Use this chat as the operator control surface. Interpret `$ARGUMENTS` as exactly one of:

- `start`: call `framework_session_start`.
- `inspect` (also the default): call `framework_session_inspect`.
- `recover`: call `framework_session_recover` to replace the registered coordinator session.
- `resume <instruction>`: pass the instruction to `framework_session_resume`. Use this to request a Plan from a named artifact or observed external reference, or to request dispatch, status, verification, review, or cancellation for an explicit Task and Attempt.

Return the tool result. Keep execution in the dedicated session. Human approval and acceptance are recorded through the operator CLI.
