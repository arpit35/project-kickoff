# A ready tool already does this: hledger. Building Outgo is a choice, not a need

As of 2026-12-24. Built from 2 notes and no dossiers: [ready tools](../research_notes/competitors/long-list.md) and
[technology](../research_notes/technology.md), both complete. What is left to decide is in
[gaps and recommendations](gaps-and-recommendations.md).

## The short version

- **You asked whether a tool already does it. Yes: hledger, by its manual.** It reads both banks' CSV files directly,
  sorts by text rules, prints category by month, gives JSON, and is free and local
  ([long list, section 1](../research_notes/competitors/long-list.md)). Nobody has run it on your files, or at all in
  this research.
- **No other tool found does all of it.** The closest small one, ledgerly, takes one bank for each run and does not cross
  categories with months. Nothing on npm does the whole job.
- **What speaks for building anyway is taste, not function:** your own Node code, nothing to install beside Node, a small
  JSON, and plain words even in the rules.
- **Outgo can be built with Node alone**, no package at run time. It needs Node 26; the owner has 22.17.1.
- **As described, its sums would be wrong in two cases:** money moved between your two banks, and, less often, two downloads
  that overlap. Both can be handled in a few lines of the plan.

## hledger or Outgo

| What counts | hledger 2.0.1 (2026-12-23) | Outgo |
|---|---|---|
| Two banks in one run, rules by text, table by month | Yes [verified](https://hledger.org/hledger.html) | Yes, once built |
| Effort before the first result | Install it, write one small rules file for each bank | Build it first; then the same two files |
| Care afterwards | Its maintainers fix it; your rules and bank settings stay yours | All yours, code included |
| Rules | A plain table of two columns, text and account, is enough; the last match wins [verified](https://hledger.org/hledger.html) | `COFFEE -> eating out`; the first match wins |
| Words you meet | `assets:` and `expenses:` in the rules; `--drop 1` hides them in the table, an alias shortens the command [verified](https://hledger.org/hledger.html) | Bank, rule, category |
| JSON of the sums | Yes, "rather large and verbose"; its CSV can be small and flat [verified](https://hledger.org/hledger.html) | Small and flat |
| Letters such as ü and € | Takes the text encoding of the system, which on Windows varies by region; one line in the rules sets it for a bank [verified](https://hledger.org/install.html) | UTF-8, else Windows-1252, on Node 26 |
| Money between your own banks | One rule skips it [verified](https://hledger.org/faq.html) | Not in your description yet |
| Two downloads that overlap | Handled by `import`, which adds to a journal [verified](https://hledger.org/hledger.html). For reports straight from the CSV files the manual describes nothing like it `[inferred]` | Not in your description yet |
| Wrong decimal mark in the settings | An error, once the mark is set [verified](https://hledger.org/hledger.html) | The same, planned |
| Network | None described for reports; `setup` asks for the newest version, `get` runs download scripts you wrote [verified](https://hledger.org/hledger.html) | Blocked by Node itself |
| Node | No, a separate program | Yes |

A fair reading: for the result alone, hledger wins, because it exists. Outgo wins only if you want to own the code or find
hledger's words in the way every month. One real month through hledger tells you which it is.

## The market and who is in it

- **Accounting in text files** (hledger, Beancount, reckon): strong and local, but you learn their vocabulary. Except
  hledger, those found need code for each bank or a ledger to keep.
- **Small command line tools** (ledgerly, whatsthedamage, clario, banktamer, my-expenses): close to the idea, each missing
  a main part: a second bank, the months, or the CSV itself. Mostly one person's project.
- **Programs with a window** (Actual Budget, GnuCash, HomeBank): bring the budgeting you ruled out in §4.4.
- **The spreadsheet, or DuckDB:** the substitute. Two banks need two imports, and you build the rest yourself.
- **Ended or quiet:** budget-cli, the nearest relative in Node, was archived; its last push was 2025-02-03 and no reason
  is given [verified](https://api.github.com/repos/joshcanhelp/budget-cli). my-expenses on npm stands at 0.0.4 from 2021
  [verified](https://registry.npmjs.org/my-expenses). Such tools go quiet when their author has what they need, which is
  no warning for a tool with one user `[inferred]`.

## The people and their problem

Desk research only: nobody was asked, and the only user is you. People who do this with rules files complain about the same
things ([long list, section 5](../research_notes/competitors/long-list.md)): every new shop needs a rule, some rows never
fit one, each bank has its own format, and an error does not say where the fault is. Nobody complained about the adding up.

## What holds and what does not, bullet by bullet

| Vision bullet | Verdict | Why | Note |
|---|---|---|---|
| North star, §2.1, §7.1 | feasible | Nothing hard in it; hledger shows that it works | both |
| §2.2 sums agree with the bank | feasible with changes | Transfers, overlaps and rows left out must be handled and shown | technology 4 to 6 |
| §1.1 to §1.3, §3.1, §3.4, §3.6 to §3.8 | feasible | Nothing found against them; §1.2 is confirmed, the formats do differ | both |
| §1.4 friends | not now | By your own words no reason to add anything | — |
| §3.2 Node without dependencies | feasible with changes | Node 26 or newer; the CSV reader and the table are written by hand | technology 2, 3 |
| §3.3 real exports stay out | feasible with changes | The folder for them has to be ignored by git; `.gitignore` does not do that yet | technology, plan table |
| §3.5 correct to the cent | feasible | Count whole cents; an amount that does not fit stops the run | technology 4 |
| §3.9 small | feasible | If the additions stay at the six in the gaps report | — |
| §4.1 to §4.4 | feasible | No bank, server or suite needed; Node 26 can block the network | technology 2 |
| §5.1 two different files | feasible with changes | Banks also differ in sign, encoding and the lines around the table; whether your two do is not known | technology 5, 6 |
| §5.2 columns by settings | feasible | By name; by position when a file has no header | technology 6 |
| §6.1 rules by text | feasible with changes | A rule must be able to say "not spending"; the first match wins | both |
| §6.2 unmatched is shown | feasible with changes | Also list the rows, and keep money in apart | both |
| §7.2 JSON | feasible | Nobody else was found asking for it; it is your own wish, and cheap | both |

## Parts of the idea that should change

| As you put it | What the evidence says | Better | Cost |
|---|---|---|---|
| Build it | hledger does it by its manual | One real month through hledger, then decide | Two small rules files |
| "What was spent" (§2.1) | A transfer is in both files and looks like spending | A rule can say "not spending"; refunds lower their category; other money in has its own line | A few lines in two features |
| Banks differ in separator, date, decimal mark and column names (§5.1) | Also in sign, encoding, lines above and below the table, pending rows | Look at the header lines of your two files first, then settings for what those two need | More in one feature |
| Sums agree with the bank (§2.2) | Nothing in the output lets you check that | One line for each file: rows read, rows left out and why, dates, money in, money out | One small feature |

## Money

Nobody pays, and running it costs nothing, with hledger or with Outgo (§1.3, §3.4).

## Rules and risks

- **A wrong sum without a message** is the real danger. A spreadsheet read 31.7 as 317 in every row of one file, without an error
  [reported](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem).
- **A bank changes its format.** It has happened
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/CHANGELOG.md). Then you change settings, in either tool.
- **Your data:** private and local in both. Real exports must not reach git.
- **Licence:** hledger is GPL-3.0, which does not matter for using it.

## Where the notes disagreed

- **hledger's newest release:** the project dates 2.0.1 on 2026-12-23
  [verified](https://hledger.org/relnotes.html); GitHub shows it at 02:14 UTC on 2026-12-24
  [verified](https://api.github.com/repos/simonmichael/hledger/releases?per_page=5). One release, two time zones
  `[inferred]`. We use the project's date; the long list is corrected.
- **What hledger does with a wrong decimal mark:** open in the long list. Settled in the manual of 2.0: an error, when the
  mark is set in the rules.
- **A byte order mark:** the manual says nothing, the project's changelog does. hledger ignores it when the encoding of the
  system is UTF-8 [verified](https://hackage.haskell.org/package/hledger-lib-1.9/changelog). On other systems it would sit in
  the header line, which the rules skip anyway `[inferred]`.

## What we do not know

| Open | Cheapest way to answer it |
|---|---|
| Does hledger read your two banks, and does it bother you? | One real month, by you |
| The real column names and signs of your two banks | Look at the first lines of each export; needed for either tool |
| Does hledger show letters such as ü rightly on your Windows? | The same trial |
| Do you move money between your two banks? G02 assumes it | One word from you |
