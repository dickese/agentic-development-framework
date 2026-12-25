# Engineering Capability MVP - Review Bundle (redacted copy)

This directory is a **copy** of the original evidence produced during the
TASK-009 vertical slice in the Photo App workspace. The originals were not
modified. Reviewers can verify them against the SHA-256 column below;
`redacted copy` rows differ only by the replacements listed at the end.

- Tested app source commit: `1c0663df551c892d5ee136bce973aaa5000d4b5a`
- App base commit: `fbe392c696e8acfb89c0b8cecef94c2908b7e263`
- Framework code commit: `321da108afb87cc1183b9df8da96116db262708f`
- Task: TASK-009 (see `TASK-009.yaml`), Attempt `mvp-attempt-01`
- Browser: Chromium 125.0.6422.26 via playwright-core, viewports 1280x800 and 1280x2600

## Contents

- `evidence-bundle.json` - top-level index binding task revision, attempt,
  environment, tested SHA, operations and acceptance mapping.
- `worktree-registration.json` - Attempt worktree registration (path names redacted).
- `TASK-009.yaml` / `photo-app.profile.json` - task definition and project capability profile.
- `operations/` - one operation-result JSON per provider operation plus captured stdout/stderr logs.
- `ui/<correlation_id>/` - `report.json` (redacted) and `screenshot.png` per browser capture.

## Original-file SHA-256 (before redaction of this copy)

| Published copy path | Original SHA-256 | Status |
|---|---|---|
| `evidence-bundle.json` | `4f6a0dc1e9c57dbbe3e835d229c446e4f7d0e75d3b8e1a66c9849fd7818c247d` | redacted copy (see below) |
| `worktree-registration.json` | `3f7d8e1eff0bb67f1bf33abd917d883b11a9016b7cca65029f39d4b0f5c504bf` | redacted copy (see below) |
| `TASK-009.yaml` | `25f84be35baca6467d2acc9446f4971d999b6922b4c7e12605a4032e7c0d7800` | identical |
| `photo-app.profile.json` | `57f15a775fecbcd9783d2a2023ad42be344995c0f0a7dd9f171fdaeb6e978a54` | redacted copy (see below) |
| `operations\1b8c0da9-9f60-4829-ab9e-82cf2252c97d.json` | `2cbd4c57e1f947551289234efb40b516fb180e9de2461f30b722ceaabdc09200` | redacted copy (see below) |
| `operations\31146a62-5883-43c1-9af6-e1aaf6098bab.json` | `88b6d57ba02f002fc55e74cf15f01e275cfd7e830ab21a993c420014d1956c6a` | redacted copy (see below) |
| `operations\31fda7ba-4c3f-4afb-a48b-226c9e882cde.json` | `2a06cb80fba7be89893422b6486fa6380a08ce1f61abea8b84da52613b2e3a84` | redacted copy (see below) |
| `operations\4e51e429-18f2-4e11-abb7-3f7c7b74a5a2.json` | `32a7353625c2cd08f43770fbabe81c64ef1e7fd99f422afe1d6ff984f0841464` | redacted copy (see below) |
| `operations\4e51e429-18f2-4e11-abb7-3f7c7b74a5a2.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\4e51e429-18f2-4e11-abb7-3f7c7b74a5a2.stdout.log` | `cf51e54fb2bcec791fa1d096c333c579d0028e90fb98fb226a76a991ef3511f8` | redacted copy (see below) |
| `operations\825eff23-24aa-47ba-a5fc-1a7024484990.json` | `6eb14f278cccd1810d858c132e85bff914b55ea4205134c1764b525c68e62de1` | redacted copy (see below) |
| `operations\825eff23-24aa-47ba-a5fc-1a7024484990.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\825eff23-24aa-47ba-a5fc-1a7024484990.stdout.log` | `40231877be0bc613aebb9b0fe68b0472776983b63b89485a871878ca94b839d1` | redacted copy (see below) |
| `operations\bc912d78-5de3-4872-bf55-bbff8804f791.json` | `ee88c9ee8825398243cf6cfca09075e24cd46300bfab91c02a262720fb3dee1f` | redacted copy (see below) |
| `operations\bc912d78-5de3-4872-bf55-bbff8804f791.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\bc912d78-5de3-4872-bf55-bbff8804f791.stdout.log` | `bb2e035482a0e4a6c8586cfd6821205266c808f380b4e46418db242f691e3e42` | identical |
| `operations\c2cbcdb9-eaa8-4482-8870-066fba66823c.json` | `bc7346835316d58fa56737fe872ddd73e4ed22a2fdbea29f6bceec065a093f62` | redacted copy (see below) |
| `operations\c2cbcdb9-eaa8-4482-8870-066fba66823c.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\c2cbcdb9-eaa8-4482-8870-066fba66823c.stdout.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\c30508c8-14dd-44ff-831d-ea1a916e1362.json` | `f582b29447e7e3c7c43d33211b3540120d1eae354bd724a27bd0b27e4271c82b` | redacted copy (see below) |
| `operations\ddcab376-832b-468f-9a8f-b778edf91b92.json` | `f2f9d57840d06029ac555a51de5fc1a899ab1fd6fadf62eb4d6ba6ca4b1bf3c9` | redacted copy (see below) |
| `operations\ddcab376-832b-468f-9a8f-b778edf91b92.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\ddcab376-832b-468f-9a8f-b778edf91b92.stdout.log` | `412d945cf8c30dcaf42d124f59ddd332b1c5eff53a70125ccef9a636dcd0edef` | redacted copy (see below) |
| `operations\f1154224-64bc-41e3-b14c-d1305891d792.json` | `881907c12aacba7319f7f3143c2122ba9dd6aba7f321fda2353ca8b0bf959ec4` | redacted copy (see below) |
| `operations\f5f27edf-4ed2-4fef-a168-8fcf554db1c2.json` | `d46bf6ae13f23b692eae9762f1ddade05382a178b6d92226a47490bfac4de782` | redacted copy (see below) |
| `operations\fa198837-45a4-48c0-81aa-e0022f5a39f9.json` | `dfbefb73bc5edb684d38fada705241cb9969a62bcc85d86225cc0618f42f1915` | redacted copy (see below) |
| `operations\fa198837-45a4-48c0-81aa-e0022f5a39f9.stderr.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `operations\fa198837-45a4-48c0-81aa-e0022f5a39f9.stdout.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | identical |
| `ui/825eff23-24aa-47ba-a5fc-1a7024484990/report.json` | `071a6e1cf3434017cfdeee90f3e2db23ce165356e9fdd3e645e2281ad96db9c6` | redacted copy (see below) |
| `ui/825eff23-24aa-47ba-a5fc-1a7024484990/screenshot.png` | `aa0de9c5d8584c57b73a473cdaafb7c822b6c6d8f3d1ebed74b55695ba7e8778` | identical |
| `ui/ddcab376-832b-468f-9a8f-b778edf91b92/report.json` | `178c5c8bcac0e12bad00053ad7bb79fab9d6bab30ed570484755f644abc3c088` | redacted copy (see below) |
| `ui/ddcab376-832b-468f-9a8f-b778edf91b92/screenshot.png` | `17d10d3006c8804035f04b2f0de4248718510f8829598a503d071f4232a2aaf7` | identical |

## Redactions applied to this copy only

- `C:\Users\<username>\AppData\Local\ms-playwright` -> `%LOCALAPPDATA%\ms-playwright`
- Absolute Attempt worktree path -> `<attempt-worktree>`
- Absolute app repository / workspace paths -> repo-relative names or `<photo-app-workspace>`

No secrets, credentials, or personal addresses were found in the reviewed
commits or screenshots. `localhost:3100` is the local dev port used for the
slice. This bundle is evidence for review; it does not mark TASK-009 accepted.