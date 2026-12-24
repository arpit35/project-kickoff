# Try hledger on one real month before you build anything

As of 2026-12-24. Critic: 4 upheld, 3 narrowed, 0 refuted.

## The short version

- **A ready tool already does your first version, by its manual: hledger.** Free, local, no journal to keep. Nobody has run
  it on your files.
- **My recommendation:** put one real month of both banks through it. Are the sums right and does it not bother you? Then
  stop here. Does it bother you? Then build, and you know why; hledger's table is then something to check Outgo against.
- **If you build,** Node alone is enough, and the plan needs six additions (G02 to G07). The two that matter most: money
  moved between your own banks must not count as spending, and your banks may need more settings than you named. The header
  lines of your two files show which.
- **You are asked two things.** The second matters only if you build.

## Questions only the owner can answer

**1. Use hledger, or build Outgo?** Recommended: try hledger on one real month, then decide. You asked to go on only if no
tool does it yet; by its manual, one does.

| For hledger | For building anyway |
|---|---|
| It exists and is maintained, with releases [since 2008](https://hledger.org/relnotes.html): no code to write, test or repair | You want Node, and code you can change yourself (§3.2). This is the strongest reason |
| Its rules cover encodings, signs and transfers. A rule can be one line, `COFFEE \| expenses:eating out`, and `--drop 1` hides the first word in the table [verified](https://hledger.org/hledger.html) | Plain words only: no `assets:` or `expenses:` even in the rules (§6.1) |
| A wrong decimal mark is an error there too | A small JSON for your scripts; hledger's is large, only its CSV can be small and flat (§7.2) |
| You need the same two settings files either way | One short command without an alias; nothing beside Node (§3.9) |

- *Against the recommendation:* only you can do the trial, since your files stay with you, and it means installing another
  program. On Windows it takes the text encoding of the system, which varies by region, so letters such as ü may need an
  extra line in the rules [verified](https://hledger.org/install.html). If you want your own Node tool in any case, skip the
  trial and say "build".
- *What changes:* with hledger the project ends here. With "build" the plan goes on with G02 to G07. The sketch for the
  trial is in the [long list, section 4](../research_notes/competitors/long-list.md); it comes from the manual and was not
  run.

**2. If you build: what counts as spending?** Recommended: a rule can say "not spending" for moves between your banks; a
refund lowers its category; other money in, such as a salary, has one line of its own.

- *Against it:* one rule more to write, and until you write it the transfer still counts. A text that is too short takes real
  payments out, which is why the total left out is shown. A purchase returned in a later month can push a category below zero.
- *What changes:* otherwise every booking is shown and you sort it out by eye; the totals then do not mean "spent".

**Taken without asking, unless you object:** plain JavaScript without a build step; the first matching rule wins; amounts in
the JSON as whole cents; no package at all, not even for development. You asked for none where it can be avoided, and for
so little code it can: tests and `node --check` do. If you would like one tool for format and common mistakes, because agents
write the code, it would be Biome; it never runs with Outgo.

**What only you can do if you build:** give the header line and one made-up row of each bank before that part is built,
install Node 26 (the owner has 22.17.1), and compare one real month with your banks.

## Ranked list

| # | Gap | Kind | Size | Confidence | In the plan today | Cost to take | Critic |
|---|---|---|---|---|---|---|---|
| G01 | A ready tool already does it | product | large | high | missing | a changed direction | upheld |
| G02 | Own transfers count as spending | product | large | high | missing | lines in two features | upheld |
| G03 | Banks differ in more than you named | technical | large | medium | there but thin (§5.1) | two header lines from you, more in one feature | narrowed |
| G05 | Sums cannot be checked against the bank | product | medium | medium | there but thin (§2.2) | a small feature | upheld |
| G06 | Unmatched rows are not listed | product | medium | medium | there but thin (§6.2) | a small feature | upheld |
| G04 | The Node here cannot block the network | technical | small | high | there but thin (§3.2, §4.2) | a line, and an install by you | narrowed |
| G07 | Overlapping downloads count twice | product | small | medium | missing | a line in one feature | narrowed |

The order is the rank; the ids stay as they were. G02 to G07 apply only if you build.

## G01. A ready tool, hledger, already does it by its manual

- **What is missing:** a reason to build that goes beyond the result.
- **Who feels it, and what they do today:** you, before anything is spent on building.
- **Evidence:** several files in one run, each with its own format, category by month, JSON
  [verified](https://hledger.org/hledger.html); straight from the CSV files, without a journal
  [verified](https://hledger.org/import-csv.html); one user rebuilds everything each month from bank CSVs with it,
  through journals it writes [reported](https://tylercipriani.com/archives/2024/10/).
- **Recommendation:** put one real month through hledger, and build only if something about it bothers you.
- **Other ways, and why not:** build at once (right if you want your own code in any case); hledger with a small Node script
  around its output (a good second step); a spreadsheet or DuckDB (you build the rest yourself).
- **The case against:** it answers a question you may have settled already. A newcomer found its rules files odd
  [reported](https://forum.plaintextaccounting.org/t/getting-into-tracking-finances-with-hledger-and-tiller-need-help-with-csv-rules/299),
  and one month of getting used to it says little about the tenth.
- **If we ignore it:** you may look after a program whose result you could have had. Nothing worse.
- **Critic:** upheld, because the manual says what is claimed and a new search, also in Node, Python, Go and Rust, found no
  second tool that does it all. Reading on made two reasons to build weaker: plain rules, and small output. Nobody has run
  it, and the encoding on Windows is where a trial is most likely to stumble.

## G02. Money moved between your own banks counts as spending

- **What is missing:** what "spent" means for transfers, refunds and money in.
- **Who feels it, and what they do today:** you, in every month with a transfer. In hledger a rule skips it.
- **Evidence:** a transfer is in both files; the first advice is to let one of the rules files skip it
  [verified](https://hledger.org/faq.html); a user with two accounts describes it
  [reported](https://groups.google.com/g/hledger/c/-UjIWaRcKlU); ledgerly adds up everything
  [verified](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/summary/summary.go). hledger keeps money in that
  no rule matches apart from spending [verified](https://hledger.org/hledger.html).
- **Recommendation:** `TO SAVINGS -> ignore` takes a booking out, and the total left out is shown; a refund lowers its
  category; other money in gets one line of its own.
- **Other ways, and why not:** find transfers by equal amount and near date (more code, and it can hide a real payment);
  leave out all money in (a returned purchase then still counts).
- **The case against:** it works only after you write the rule. Until then the transfer stands among the unmatched rows,
  where you can see it (G06).
- **If we ignore it:** a month is too high by every transfer, without a message.
- **Critic:** upheld, because all sources say what is claimed and nothing was found against it. The treatment of refunds and
  other money in is our own reasoning. Its two weak points now stand in question 2.

## G03. Banks differ in more than separator, date and decimal mark

- **What is missing:** sign, encoding, lines around the table, rows to leave out.
- **Who feels it, and what they do today:** you, on the day you put in the real column names.
- **Evidence:** of 124 formats 23 have columns for in and out, 8 a column for the direction, 8 show spending as positive, 20
  have no header [verified](https://github.com/bank2ynab/bank2ynab/blob/develop/bank2ynab/data/bank2ynab.conf); one bank
  changed encoding, names, date format and separator
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/beancount_dkb/extractors/ec.py).
- **Recommendation:** look at the header line and one made-up row of each of your two banks before this part is built, and let
  the settings cover what those two need. In any case the date pattern and the decimal mark are stated, never guessed, and the
  header is found by its column names, not by a line number.
- **Other ways, and why not:** build all sign conventions and about ten settings at once. Right only if the two header lines
  cannot be had before.
- **The case against:** you have two banks, not 124. They may need nothing beyond what you named.
- **If we ignore it:** the tool passes its tests with invented files and may fail on yours.
- **Critic:** narrowed, because the counts hold but show how much banks can differ, not what your two do. Cut: confidence from
  high to medium, and settings built in advance for formats you may not have (§3.9). The link for the bank that changed its
  format now goes to the code, which shows all four changes.

## G04. The Node on the owner's computer cannot block the network and misreads the euro sign

- **What is missing:** a minimum version. You said "Node".
- **Who feels it, and what they do today:** you; 22.17.1 is installed here.
- **Evidence:** some Windows-1252 characters are wrong from 22.13.0 on [verified](https://github.com/nodejs/node/issues/59515), fixed
  in 22.22.1 [verified](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V22.md); the network can be blocked
  only from Node 25 on [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/cli.md); both tried on the owner's computer, the euro sign
  among the wrong characters ([technology, section 2](../research_notes/technology.md)).
- **Recommendation:** require Node 26, say so in one sentence when it is older, and start the tool under `--permission` with
  only reading files allowed.
- **Other ways, and why not:** 22.22.1 or newer gets the characters right, but cannot block the network, and its support ends
  on 2027-04-30.
- **The case against:** if both banks write UTF-8, the first fault never reaches you; letters such as ü are right in any case.
  Node calls its permission model a seat belt, not a wall. A newer Node also reaches your other projects, unless you keep
  both versions `[inferred]`.
- **If we ignore it:** now and then a wrong character without an error, and only the code itself says that nothing is sent.
- **Critic:** narrowed, because both faults are real (tried again) but smaller than told: few characters are hit, and a tool
  without network code sends nothing on any Node. Cut: size from medium to small. The recommendation stays, as support for
  Node 22 ends on 2027-04-30.

## G05. Nothing lets you check the sums against the bank

- **What is missing:** the numbers that §2.2 needs. A table by category cannot be compared with a bank statement.
- **Who feels it, and what they do today:** you, in the first real month.
- **Evidence:** a user who rebuilds everything from bank CSVs compares the balances with the bank and searches the bookings when
  they differ [reported](https://tylercipriani.com/archives/2024/10/); a spreadsheet read 31.7 as 317 in every row of one file,
  without an error [reported](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem);
  ledgerly prints count, period, money in and money out of a run
  [verified](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/summary/summary.go). That one line for each file is
  the right answer is our own reasoning `[inferred]`.
- **Recommendation:** one line for each file: rows read, rows left out and why, first and last date, money in, money out.
- **Other ways, and why not:** compare with the balance in the file (not every export has one).
- **The case against:** more output for a tool that should be plain. After the first months you will not read it.
- **If we ignore it:** a missing or doubled row is noticed late or never.
- **Critic:** upheld, because §2.2 itself needs these numbers and one user was found who makes the comparison every month.
  Corrected: ledgerly prints most of them, so it is not true that nobody does. Struck out: the converter that reads 0.0, which
  strict reading (§3.5) already prevents.

## G06. You see that something is unmatched, but not what

- **What is missing:** the rows themselves. §6.2 only keeps them in the sum.
- **Who feels it, and what they do today:** you, whenever a new shop appears; with hledger people list the unknown account.
- **Evidence:** a hledger user finds a rule for every single payee "overkill"
  [reported](https://forum.plaintextaccounting.org/t/can-hledger-import-use-account-mappings-from-previous-transactions/84);
  another lists what landed in `expenses:unknown` and writes the next rules from it
  [reported](https://tylercipriani.com/archives/2024/10/); the author of one script still sorts about 15% of the rows by hand
  [reported](https://dev.to/nicodev__/built-a-script-to-categorize-expenses-automatically-saved-3-hoursmonth-28mh).
- **Recommendation:** an option that lists the rows no rule matched, the largest amount first.
- **Other ways, and why not:** ask in the terminal and store the answer (the tool would have to write files).
- **The case against:** one more option; the JSON could carry these rows instead.
- **If we ignore it:** the unmatched part grows, and the table says less every month.
- **Critic:** upheld, because one user was found who works exactly this way. Struck out: "a bit unpleasant" as the words of
  hledger's maintainer. The issue quotes a Reddit answer without a name, and its writer never had the problem; a real
  complaint from the same discussion takes its place.

## G07. Two downloads that overlap count the same payment twice

- **What is missing:** what happens when you download again before a month is over.
- **Who feels it, and what they do today:** you, now and then. hledger handles it when it imports into a
  journal; for reports straight from the CSV files its manual describes nothing like it. ledgerly drops equal rows, also two
  real ones [verified](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/merge/dedup.go).
- **Evidence:** hledger skips what an earlier import has seen, and says that duplicates in bank files cannot be told
  reliably in general [verified](https://hledger.org/hledger.html); its check goes by
  date, so a user found that payments which clear late are missed
  [reported](https://groups.google.com/g/hledger/c/h5uuSLWsd9U).
- **Recommendation:** say so when the dates of two files of one bank overlap, and name the files and the days.
- **Other ways, and why not:** count equal rows as often as the file with most of them has them (keeps two equal coffees; the
  next step if a bank only exports fixed spans, but it loses payments when two accounts of one bank are read together); drop
  every equal row (loses the second coffee).
- **The case against:** one file for each bank and month avoids it without any code, and after the message you still repair the
  files by hand.
- **If we ignore it:** a month is sometimes too high; the dates in the line for each file (G05) would give it away.
- **Critic:** narrowed, because the nearest tools handle it, but nobody was found complaining about double rows; the thread is
  mainly about missed ones. Cut: from removing rows to a message, and from medium to small, since every way of removing rows
  found can also lose a real payment.

## What to leave out

- Asking in the terminal, learning, categories by an AI service: guesses, files to write, or data that leaves the computer.
- Splitting one purchase into two categories: a bank file does not know what was in the basket.
- Finding transfers automatically, ready profiles for other banks, Excel and PDF files, charts, budgets, a web page.
- An option that says which rule matched: whatsthedamage has one, nobody was found asking for it.

## Already right in the plan

- Local and without a server (§4.1 to §4.3): nothing in the job needs more.
- Rules by text (§6.1) and settings outside the code (§5.2): what the working tools do too.
- Correct to the cent (§3.5): count whole cents, and stop with file and line at an amount or date that does not fit.
- Real exports stay out of the repository (§3.3). One line is missing: `.gitignore` has to name the folder for them.

## Refuted

None.

## What this rests on

- **hledger was read about, not run.** One real month is worth more than anything here.
- **Your two bank files are unknown.** G03 rests on other banks; the two header lines would show what of it you need.
- **G05 to G07 rest on one or two voices each**, and on what the nearest tools do. Nobody was asked, and you are the only user.
- **Whether you move money between your two banks** was assumed for G02; you never said so.
