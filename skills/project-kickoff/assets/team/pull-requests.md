# Pull requests, and several people

For everybody who runs a main session here, and for whoever approves. Nothing reaches the default branch, called `main` below, but through a pull
request. This page takes the place of every push and merge that [`running-slices.md`](running-slices.md) and the
[process](../plan/delivery-process.md) name. The steps between them stay: the brief, one implementer, one validator who is another agent, the
slice's check, the records, the milestone's pass, the owner's gates. The approval comes on top and replaces none of them.

- [Who does what](#who-does-what)
- [Take a slice](#take-a-slice)
- [From PASS to the merge](#from-pass-to-the-merge)
- [While a request waits](#while-a-request-waits)
- [The milestone, and the plan](#the-milestone-and-the-plan)

## Who does what

| Who | Does |
| --- | --- |
| The holder: the person whose main session has the slice | Takes it, has it built and validated, opens the request, answers for it, merges it |
| The approver: [[FILL: who, by name or team, and for which files somebody else as well]] | Reads the change and approves it. Never the holder, and never an agent: a session that approves with a person's account has approved its own work |
| The lead: [[FILL: name, and who stands in; or delete this row when one person builds]] | Keeps what there is only once: the order of the plan, "Next step" in the ledger, the milestone's pass, the gates, the talks with the owner |

A person may build a slice by hand. The brief, the report and the validator are the same.

**Each slice is one branch and one request.** The branch, `slice/s-003`, says who has the slice, because every computer can see it. The ledger cannot:
each branch carries only the rows of its own slice, until they are merged.

| You see | It means |
| --- | --- |
| A branch `slice/…` on the remote | Taken, by the author of its last commit |
| An open request | Built and validated, waits for its approval |
| `validated` in the ledger on `main` | Approved and merged. There is no status in between |

`in_progress` on your own branch is therefore your work, and the resume protocol holds for it alone.

## Take a slice

Before step 2 of "One slice, step by step":

```bash
git switch main
git pull --ff-only --prune
git branch --remotes --list "origin/slice/*"      # what others hold
node research/plan/next-slices.mjs                # the first ready one that nobody holds, and that changes no file of a held one
git switch -c slice/s-003
```

Then write its brief as step 2 says, and before you start the agent:

```bash
node research/delivery/tools/record.mjs start S-003 --role implement
git add research
git commit -m "chore(delivery): start S-003"
git push -u origin slice/s-003
```

**The push decides.** When it is refused, somebody was faster: go back to `main`, delete your own branch, and take the next slice. This first commit
holds a brief and records, no code. It is the only thing that is pushed before its validation.

Do you give a slice back? Tell the lead, then delete its branch on the remote. Never delete or push to the branch of somebody else: ask them.

## From PASS to the merge

After step 7, with the slice and its records committed on its branch:

1. **Bring `main` in**: `git fetch origin`, then `git merge origin/main`. Git keeps the lines of both sides in the ledger and the lists. The plan's three
   generated pages collide nearly every time, and nobody solves that by hand: `git checkout --theirs research/plan/roadmap.json research/plan/milestones.md research/plan/slices.md`,
   and the next command writes them again. The rest is solved as the table in `running-slices.md` says. Did both sides give the same new
   id? Yours takes the next free one, since nobody outside your branch names it yet. Then `record.mjs after` is green.
2. **Push, and open the request**: `gh pr create --base main --title "<the slice's commit subject>" --body-file <file>`. The text names the slice, links its
   validation report, and says where the approver should begin.
3. **The approver begins with section 6 of that report**, the validator's own repairs: nobody but the validator has seen those. Then the change
   against its criteria, and a try where there is something to use. [[FILL: what the trade or the owner wants looked at as well; or delete this]]
4. **Something has to change?** Continue the validator, which knows the slice: it repairs on the same branch, a behaviour with a failing test
   first, runs `--after-fix`, and adds the defect to its report. Commit, push, and the approver looks at the new part. A wish that the slice never
   promised becomes a slice of its own.
5. **Merge** when it is approved and `ci-gate` is green, with a merge commit: `gh pr merge --merge --delete-branch`. Never squash or rebase, because briefs and
   reports name commits, and those would be gone. A red job is repaired like a wish of the approver.

## While a request waits

Do not wait for it: take the next slice, from `main` as above. It does not know the waiting one and need not.

Only a slice that depends on the waiting one has to hold. When nothing else is ready it may start on top: `git switch -c slice/s-004 slice/s-003`, and its
request gets `--base slice/s-003`, so that the approver sees only what is new. Such a stack is merged from the bottom up, and a change
at the bottom has to be brought into every branch above it. So when requests pile up, approving comes before building.

**`lanes` stays `single`.** Lanes are several folders on one computer for one session, and their records would land in the request of another slice. A team
builds side by side because each person has a computer, a clone and a slice of their own. `maxAgents` holds for each computer.

## The milestone, and the plan

- **The milestone's pass** is the lead's. When the requests of all its slices are merged, it runs on a branch `milestone/m0` from `main`. The tester's
  repairs, the evidence and the records are one request. The next milestone starts when that is merged. A deferred defect becomes a fix slice that
  anybody may take.
- **So is the checkpoint run**, where the project has turned it on. When `next-slices.mjs` says that one is due, the lead runs it on `main` with every merged slice in it, and tells
  the others: nobody takes a new slice before it is green. What it finds is repaired on one branch, with one request.
- **The plan changes in one place**: whoever wants another order, another cut or a new decision tells the lead, who changes it in a request of its
  own. A follow-up or a fix slice that your own slice raised goes with your request.
- **The owner's gate is not an approval, and an approval is not a gate.** The approver says that a change is right, the owner that the product goes on.
