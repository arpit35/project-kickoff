# Research: from the tracks to recommendations (K2, K3)

For the main session. Which tracks this project needs was settled in [intake.md](intake.md); how to run agents is in
[orchestration.md](orchestration.md). You do none of the research yourself: agents read the pages, you read their
answers.

Contents: [K2 research](#k2-research) · [K3 gaps and recommendations](#k3-gaps-and-recommendations) ·
[The owner's answer](#what-the-owner-can-answer) · [When not to build](#when-the-answer-is-do-not-build-it) ·
[The page for the owner](#the-page-for-the-owner)

## K2 Research

### The queue

Each track has a brief in `<skill>/assets/prompts/research/` and writes into `research/research_notes/`. Start your
rows in the order of the table, and whenever an agent finishes, the next that is ready. "Ready after" is real, because
the brief reads that note; a joined row waits for what its briefs need from *other* rows, a track you left out holds
nothing up.

| Track | Brief | Output | Ready after | Why here |
|---|---|---|---|---|
| Existing code | `codebase-inventory.md` | `codebase.md` | | changes most other questions |
| Competitor long list | `competitor-long-list.md` | `competitors/long-list.md` | | many other tracks read it |
| Users, jobs, pains | `users-jobs-pains.md` | `users.md` | | without a pain there is no gap |
| Technology and feasibility | `technology.md` | `technology.md` | existing code | what cannot work must be found first |
| Market and category | `market.md` | `market.md` | | says whether there is room at all |
| Security, privacy, rules | `security-privacy-regulation.md` | `security-and-rules.md` | | a law can stop a product |
| Dossiers on products that clearly matter | `competitor-dossier.md` | `competitors/<product>.md` | long list, users | deep reading takes longest |
| Demand, pricing, model | `demand-pricing.md` | `pricing.md` | long list | prices of the products found |
| UX patterns and flows | `ux-patterns.md` | `ux.md` | long list, users | studies the products that users name |
| Platform and running cost | `platform-cost.md` | `platform.md` | technology | costs follow from what must run |
| Distribution and launch | `distribution-launch.md` | `distribution.md` | long list, users | looks where those users already are |
| Stack and versions | `stack-versions.md` | `stack.md` | technology | late, because versions age |
| Other dossiers, deep dives | the dossier brief, or your own | | the broad rows | decided after the wave |

Move a row up when it can stop the project: for a medical product the rules come first. One that may well end it runs
[alone](intake.md#sizing-the-research) until its answer is there. All rows share the session's search allowance: say
so once when the owner wants more agents at once.

**A track that is not in the table** gets a brief of your own, like the others: a goal, the questions in order of
importance, the output file. Save it as `research/research_notes/<track>-brief.md`. The part on trades with rules of
their own in `security-privacy-regulation.md` can be a row by itself.

### Filling the table

`research/research_notes/README.md` holds a line of short cells for each row, and below the table a section `### R3`
with its **focus**. The ledger gets a row as well, by command. A joined row names all its briefs, a split one the
brief and its part. Note there what was left out, and why.

The focus is a few numbered points on what matters for *this* product, so that you can tick them off later. Name the
bullets of the vision, the products the owner mentioned, what is known already, and the belief that would hurt most if
it were wrong. **A question belongs to one row**; where another touches it, write "R2 answers this", or two agents
bring two answers.

> Good: "The owner expects teams to pay per team (§1.3). Does anyone in this field do that, and what do small teams spend now, in the country of §3.3 first? Who decides to buy: R2 answers this."

### Starting an agent

Write both folders in full.

```text
You are R3 of the research for <project>. Work in that folder only.
Read <skill>/assets/prompts/research/_shared.md, then <skill>/assets/prompts/research/technology.md, then row R3 and its section in
research/research_notes/README.md. Write only research/research_notes/technology.md. Beside you R1 writes users.md and R2 market.md.
```

Add what is true for this session:

- It was started in another folder: "You may have been given the `CLAUDE.md` of another project. It does not apply
  here."
- The existing-code track needs a general-purpose agent, because it runs commands; its brief says which.
- It may not read the skill's folder: paste the briefs into the message.

### When it answers

1. The note's first line says `Status: complete`. If not, continue the same agent. If it wrote into a JSON file, run
   `node research/plan/check-research.mjs --before-critic` yourself.
2. Read the answer, not the note, and **hold it against the focus you wrote**, with what another row passed on to this
   one: every point is answered, not found, or left out for a reason. If one is missing, continue the same agent.
3. Look for the label (never pass a claim on one step stronger than it came), the date on whatever moves, and the
   link. Open the page of one claim that would change the plan.
4. Tell the owner now, in a line or two and without a recommendation, what changes the vision, a legal question, a
   dead mechanism.
5. What it found against another note goes into "Contradictions and corrections" in `research_notes/README.md`, where
   the synthesis settles it.
6. Set the row to `done`, correct the focus of rows that have not started, start the next.

If the web tools are missing or refuse everything, stop and tell the owner. Research from memory is not research.

### After each wave: size it again

When the broad rows are in, plan as if anew: add, drop, join or refocus rows, write the change and its reason under
the tracks table, and tell the owner in a line or two. Ask again only when it becomes much more than they agreed to.

- **Dossiers follow from who really matters**, not from a number: a product that users name while describing the
  problem, that comes closest to the owner's approach, whose price sets what people expect, or that most people use
  instead (a spreadsheet or an assistant included). When two teach the same, take one; when nobody matters, none.
- **Ended products** share one row: why they ended says most about the idea.
- **Deep dives** only when you can name the decision one settles.
- **Spikes** answer what only an experiment can: in `research/spikes/`, as an early slice in K5, or before the plan
  when the whole idea hangs on one.

Stop when all of these hold:

- Every bullet of the vision has a verdict, or a named reason why it has none.
- Every decision that K4 will need has evidence for more than one option.
- The last notes changed no decision and named no new competitor that matters.
- The beliefs that would sink the product if they were wrong have been checked, or are written down as unchecked.

## K3 Gaps and recommendations

One after the other, because each needs the file before it:

| Row | Agent | Brief | Writes |
|---|---|---|---|
| `G1` | `market-researcher`, new | `synthesis.md` | `reports/landscape.md`, `research-digest.json`, `competitor-matrix.json` |
| `G2` | `market-researcher`, new | `gap-analysis.md` | `reports/gaps-and-recommendations.md`, `gaps.json` |
| `G3` | `research-critic`, never one that did any of the research | `critic.md` | the verdicts, carried into every file |

One agent does G1 and G2 when it can hold all the notes in mind; it reads both briefs and gives one answer. After G1
and G2 run `node research/plan/check-research.mjs --before-critic`, after G3 without the flag; the gap report then
begins with `Status: complete, critic done`. Send what the check finds back to the agent that wrote the file. Give G3
the files and not your opinion of them, or it will confirm it.

**A verdict counts only when every file says it.** The critic carries it through the gap's own fields, the reports,
the other JSON files and the notes; the check sees only a field that did not change. So before you close G3, continue
the agent of G1 with "After the critic" in its brief: it looks for what was missed, and may object to a verdict that
goes too far. You decide, and the critic enters it.

### Reading the result

Half of the value is in what is wrong with the owner's own plan: send back an analysis that only praises the idea.
Every recommendation ends up in exactly one place: something to build becomes a feature with `origin: "gap"` and
`gapRefs` (K5); a real choice, or a change to what the owner asked for, a decision with options (K4); what others have
and we should not, a line in "What to leave out"; what only the owner can do, such as talking to users or a lawyer, a
row in `owner-actions.md` (K4).

### Showing it to the owner

**First ask what only the owner knows.** Take the point the critic calls the weakest, and what the notes leave to the
owner. If an answer could turn the recommendation, ask that alone, and recommend after it: a doubt the owner could have
cleared up in one sentence is not a finding.

Then the first `GATE`: one screen, in chat, in this order, complete without opening a file. Link the two reports only
for somebody who reads such files; they are written for the agents that come after.

1. **The answer.** Does the idea hold? One or two sentences. Bad news first, with the nearest version that holds. Then
   what the recommended way cannot do where they will use it, and what it makes them do by hand: a drawback the
   reports know is told before the yes. When it is a finished thing, name the runner-up too: its price, and why it is
   second.
2. **The market** in two or three sentences: empty, crowded or abandoned, and who the real rival is.
3. **What I would change in your idea**, a few lines: your plan, the better way, why. A wish of theirs that is dropped
   stands here, with the best reason for keeping it.
4. **The gaps worth taking**, one line each, with a link to the page that shows it.
5. **What else I would leave out**, and what speaks for it.
6. **How sure we are.** What the critic refuted, what could not be read, what is assumed, and that no real user was
   asked. The note on users ends with an interview guide: suggest a few talks meanwhile. A release that waits for the
   answer of an authority or a partner is told as a risk: what happens after a no, and what when nothing comes. An owner
   with a date hears what is known about it, and what is not ([Time](working-with-the-owner.md#time)).
7. **The questions only you can answer**, few, each with the recommended answer first and what each answer asks of
   them: money at once and per month, their own work, what must happen before they can use it. What you assumed at the
   start and the result depends on, such as the country, is one of them.

**If it does not fit, or the owner is not from the trade, cut in this order:** 5, 2, the gaps that need no answer now,
the reasons in 3. The answer, what to choose and what it asks of them, and how sure we are always stay. Say "a
finished website you pay for every month", not "a hosted service".

### What the owner can answer

| Answer | What follows |
|---|---|
| Go on | the questions become K4: see [planning.md](planning.md) |
| Change the idea | rows for what the change touches and nothing else, synthesis, gaps and critic for them, this gate again |
| Build their own, although a ready tool does it | right for their own use, or to learn. Narrower: what they use themselves, or what the tool lacks; the tool's results are what ours are checked against. The first decision of K4, with the tool, the runner-up and their reason |
| Try the finished thing first | a trial, see below |
| End here | [do not build it](#when-the-answer-is-do-not-build-it) |

**A trial** has a result that would lead to building. Where none would, it is an end, and the trying is the first step
on the owner's page. A trial needs an account, so only the owner can do it. Before you recommend it, know from the
service's own help what it allows without paying, and say so: the step that decides may need a paid plan. A fair one
takes a real case from start to finish, with everyone who has to take part; which points decide is written down before,
on [their page](#the-page-for-the-owner). A point that could not be tried is open, not a "no". After a real "no" comes
the runner-up, and only then "build". The `GATE` row stays open and names the trial. Meanwhile only what holds either
way goes on, such as collecting their texts and data. Plan and code wait, because the trial can make them needless. An
owner who does not want to wait hears that once; then it goes into `owner-actions.md`, before the first slice.

### When the answer is: do not build it

A ready tool that does the job, a mechanism that cannot work, a law that forbids it: recommend plainly to end here.
For a ready tool also say what it lacks, and how the data gets out again. Only the owner's own words end the project.
Then, in this order:

1. **The ledger**, at once: rule 5 of the resume protocol in `PROGRESS.md` says how a project ends there. The command
   names what is still to write, which is the next three points.
2. **The gap report** gets a section `## Decided` below its title: what was decided and why, and what would change the
   answer (a price, a missing function, more users).
3. **The page for the owner**, see below.
4. **The root `README.md`** gets the result in one sentence, with links to both files. How an ended idea is opened
   again stands in `research/README.md`. Remove nothing; the research needs the files.
5. **Your last message** holds the first step in full, so that they can begin without the page. Then where the page
   lies, with its full path, and how it opens; offer to open it for them now. They should send it to themselves, because
   they will want it on another device and in half a year. Last, how they come back: the folder, and "this is how it
   went".

### The page for the owner

For a trial and for an end; the message that goes with it is point 5 above. It has to work by itself, weeks after this
chat is gone, so it is written in the owner's language. For an owner who does not program it is
`reports/first-steps.html`: one file that opens in the browser with a double click, also on a phone it was sent to, and
prints. Making it needs no program: the agent of the gap report writes plain HTML with a few lines of style in the same
file. Only somebody who works with such files gets `first-steps.md` instead.

- **In it, in this order:** the first step with everything it needs; the later ones, each with the event that starts it;
  the same steps for the second choice; a table to note how it went each time; the day to decide, with a rule for every
  result, "neither" and "could not be tried" included.
- **What has to be copied stands alone in a box**, exactly as it will be pasted: a message, a formula. The box is a
  `<pre>` that wraps on the screen, with each paragraph in one line, so that no line break comes along. A list is a real
  table and pastes into a spreadsheet. Buttons are called what the screen calls them.
- **Not in it:** scripts, anything loaded from elsewhere, Markdown signs, ids and labels, links to other files of the
  project, real people's data.
- **Take the steps whole from the corrected report**, and walk through each once more in the owner's place and on their
  device: also the second choice, each kind of person who gets one of the messages, each combination of results. Nothing
  the critic cut comes back, here or in your message. A text the law asks for is a draft, and says so.
