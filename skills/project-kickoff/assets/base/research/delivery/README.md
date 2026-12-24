# Delivery records

What each slice was asked to do, what was built, how it was checked, and how each milestone passed. The rules are in
[`../plan/delivery-process.md`](../plan/delivery-process.md), the steps with their commands in [`running-slices.md`](running-slices.md); this
page says where things are.

| Path | Written by | What it is |
| --- | --- | --- |
| `briefs/S-001.md`, `S-001-validator.md` | Coordinator, rendered from the plan | What the agent has to do. `T1.md` is a brief for work on the tools, written by hand |
| `reports/S-001-implementation.md` | Implementer | What was built, feature by feature; first line `Status: …` |
| `reports/S-001-validation.md` | Validator | Evidence for each criterion and each box; first line `Verdict: …` |
| `reports/S-001-validation-r1.json` | Validator | The defects as data: fixed or deferred |
| `milestones/M0/` | Milestone tester; `brief.md` by the coordinator | `report.md`, `defects.json`, `gonogo.json`, `evidence.md` |
| `followups.md` | Coordinator | What came up outside a slice's write set, and where it lands |
| `decisions-log.md` | Coordinator | Every decision applied or changed |
| `owner-actions.md` | Coordinator | What only the owner can do |
| `actuals.csv` | Coordinator | One line per agent run. Building agents do not open it |
| `logs/` | `verify.mjs`, which makes the folder | Full logs, on this machine only, not in git |
| `templates/` | Coordinator | The shapes of all of the above |
| `tools/` | Tooling steps | The delivery tools, with their own [README](tools/README.md) |
| `delivery.config.json` | Coordinator | The project's commands, limits, lanes and agents at once |

Reports are written while the work happens and are not rewritten afterwards. A session that was cut off continues from the first missing section.

The coordinator writes ledger, plan statuses and lists with `node research/delivery/tools/record.mjs` (`--help` shows its commands), so that they
change together. `node research/delivery/tools/check-records.mjs` checks that the plan, the ledger and the reports say the same:

- without a flag: everything; run it after each status change and before you commit records;
- `--implementation S-001` or `--validation S-001`: one report is complete; the agent runs it before handing back, the coordinator before going on;
- `--message <file>`: a commit message is ready to use.
