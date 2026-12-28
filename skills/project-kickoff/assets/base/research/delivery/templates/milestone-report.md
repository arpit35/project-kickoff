Verdict: partial, next: [[FILL: the step you work on]]

<!-- The first line is `Verdict: go` or `Verdict: no-go` when you hand back. Write each part when its step is done.
     Remove this comment. -->

# MN milestone report

[[FILL: title and release]] · Slices: [[FILL: ids]] · Commit: [[FILL: sha]] · Single pass

## 1. Everything, once

| Suite | First run | Final run |
| --- | --- | --- |
| [[FILL: suite]] | [[FILL: counts, failures]] | [[FILL: counts]] |

Repaired tests, proven together with those that waited from the slices: [[FILL: the last line of `prove.mjs --waiting`; or "none"]]
Tools the last line names as not installed, and what stayed unchecked: [[FILL: or "none"]]

## 2. Scenarios

| Scenario | Test file | Cells passed | Cells waiting, and for what |
| --- | --- | --- | --- |
| [[FILL: M0-1 and its title]] | [[FILL: path]] | [[FILL: n of N]] | [[FILL: or "none"]] |

## 3. The matrix

[[FILL: what `node research/delivery/tools/matrix-report.mjs --milestone MN` prints on the final build, unchanged]]

Cells that did not run, and what each waits for; tests meant for some cells only, and why: [[FILL: or "none"]]

## 4. What you saw

[[FILL: what looked wrong although the tests passed; every changed baseline, what changed and which slice meant it; or "nothing"]]

## 5. Defects

Also in `defects.json`: `{ "milestone": "M0", "date": "...", "defects": [ { "id": "M0-D1", "severity", "area", "scenario", "cells": [], "summary",
"fixedBy": "tester" or null, "deferred", "fix" or "reason", "files": [], "followUp" } ] }`. Severity: `blocker`, `major` or `minor`. Area:
`acceptance`, `scope`, `production`, `interface`, `a11y`, `tests`, `observability`, `security`, `data`, `deps`, `docs` or `process`, unless `defectAreas` in `delivery.config.json` names others.

| Id | Scenario and cells | What was wrong | Fix with files, or why deferred | After the fix |
| --- | --- | --- | --- | --- |
| [[FILL: M0-D1, or "none" in one row]] | [[FILL: where]] | [[FILL: one line]] | [[FILL: one line]] | [[FILL: result]] |

## 6. Gate

One line per item; the machine-readable form is `gonogo.json`.

| Item | Result | Evidence |
| --- | --- | --- |
| [[FILL: the gate item]] | [[FILL: pass, fail or n/a]] | [[FILL: path or link; for n/a the reason]] |

## 7. Verdict

[[FILL: one paragraph, taken on the final run: go, or no-go with the deferred defects, failed items and cells]]

- For the owner: [[FILL: each thing a bullet of its own; or "none"]]
