Verdict: partial, next: [[FILL: the step or feature you work on]]

<!-- The first line is `Verdict: PASS` or `Verdict: REJECT` when you hand back. Write each part when it is done:
     a cut-off session continues from the first missing part. Remove this comment. -->

# S-NNN validation report

Tier: [[FILL: full or light]] · Base: [[FILL: commit]] · Single pass

## 1. The diff

[[FILL: files by area in a few lines; every file outside the write set with your judgement of its reason; every file the report does not mention]]

## 2. The runs

| Run | Result |
| --- | --- |
| The implementer's own check | [[FILL: counts, red steps]] |
| `--check`: the slice's own tests and yours, once | [[FILL: counts; coverage where the run measured it; older tests you added with `--specs`, and why]] |
| `--after-fix`, `--resume` or a step again | [[FILL: what ran again and the result, or "none"]] |

Last line: [[FILL: ok and final; tools it names as not installed, and what stayed unchecked]]
Left to the milestone: [[FILL: the environments, sizes and systems a criterion names and this slice did not run; or "nothing special"]]
Tests that failed only sometimes: [[FILL: test, cause, the path of its `proof.json`; or "none"]]
Advisories the slice did not bring in: [[FILL: for the coordinator, or "none"]]

## 3. Acceptance

One row for each criterion of the brief, by its id. `Met` is `yes`, `deferred S-NNN-R1-n` or `owner`.

| Criterion | Evidence you opened | What the test asserts | Met |
| --- | --- | --- | --- |
| [[FILL: its id and a few words, for example "AAA-01 #1 asks before it deletes"]] | [[FILL: test file and title, or what you ran or opened]] | [[FILL: what the user gets]] | [[FILL: yes, deferred with the id, or owner]] |

## 4. Definition of done

The boxes of `research/plan/delivery-process.md`, section 6, by name. Result is `met`, `n/a` or `deferred`. `n/a` needs a
reason, `deferred` the defect's id. Boxes with one answer may share a row: `Outside services, Stored data`. In the light tier the
boxes it does not judge are one row: `the rest`, `n/a`.

| Box | Result | Evidence or reason |
| --- | --- | --- |
| Criteria | [[FILL: met, n/a or deferred]] | [[FILL: evidence, reason or defect id]] |

## 5. What you tried by hand

[[FILL: how you used the feature, what you tried that the implementer may not have, and what happened. What a user would not expect is a defect and stands in section 6]]

## 6. Defects

| Id | Severity | Area | What was wrong | Fix with files, or why deferred |
| --- | --- | --- | --- | --- |
| [[FILL: S-NNN-R1-1, or "none" in one row]] | [[FILL: blocker, major or minor]] | [[FILL: area]] | [[FILL: one line]] | [[FILL: one line]] |

## 7. Verdict

[[FILL: one paragraph; for REJECT numbered reasons: criterion, evidence, why it cannot be met]]

- Blocked by owner: [[FILL: criteria, by id, that wait only for a key, an account or an approval; or "none"]]
- For the owner: [[FILL: each question of its own bullet, with the answers they can choose from; or "none"]]
- For another slice: [[FILL: what is wrong or missing outside this one, with the file and the slice it belongs to; or "none"]]

<!-- The record next to this report, `S-NNN-validation-r1.json`. Leave this block out of your report.

{
  "slice": "S-001",
  "round": 1,
  "validationTier": "[[FILL: full or light]]",
  "date": "[[FILL: YYYY-MM-DD]]",
  "verdict": "[[FILL: PASS or REJECT]]",
  "defects": [
    {
      "id": "S-001-R1-1",
      "severity": "major",
      "area": "tests",
      "criterion": "AAA-01 #2",
      "summary": "One line: what was wrong",
      "fixedBy": "validator",
      "deferred": false,
      "fix": "What you changed, with the files"
    },
    {
      "id": "S-001-R1-2",
      "severity": "minor",
      "area": "docs",
      "criterion": "Box Docs",
      "summary": "One line: what was wrong",
      "fixedBy": null,
      "deferred": true,
      "reason": "Too large for this session, or what the owner has to decide",
      "followUp": null
    }
  ],
  "blockedByOwner": [],
  "testsLeftOut": [{ "test": "an older test that --leave-out took out", "why": "The reason you gave" }],
  "testsToName": [{ "path": "a file under testsToName", "answer": "The tests you named, or none and what you searched for" }],
  "checks": { "run": "[[FILL: number]]", "passed": "[[FILL: number]]" }
}

verdict: PASS | REJECT. severity: blocker | major | minor.
area: acceptance | scope | production | interface | a11y | tests | observability | security | data | deps | docs | process, unless `defectAreas` in
delivery.config.json names others.
A fixed defect has fixedBy "validator", deferred false and a fix. A deferred one has fixedBy null, deferred true and a reason.
The coordinator fills followUp with the id of the slice that takes it. No defects: "defects": [].
testsLeftOut and testsToName repeat what the run knew, because its log is not committed. Nothing there: [].
checks counts the steps of your final run. Every defect here has its row in section 6, and the other way round.
-->
