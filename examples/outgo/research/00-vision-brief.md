# Outgo: vision brief

A command line tool that reads bank CSV exports and shows what was spent on what, month by month

Written 2026-12-24 from what the owner said. This is what the product must become, in the owner's meaning. Every
feature, slice and milestone in `research/` traces back to a numbered bullet here (`visionRefs: ["§5.1"]`), or says
openly that it comes from the research or from a gap.

**How this file is kept**

- Bullets have fixed numbers: `**5.1**`. A number is never reused or moved. A new bullet takes the next free number in
  its section and says `(added YYYY-MM-DD)`; a changed one keeps its number and says `(changed YYYY-MM-DD)`; a dropped
  one stays, struck through, with the reason. New areas take the next free section number.
- `(assumed)` marks what the owner did not say and the coordinator filled in. The owner confirms or corrects these at
  the direction gate.
- One wish for each bullet: what the owner wants to happen for the user. How it is built belongs in the plan. When the
  owner did ask for a certain way of building it, write that down too: the research checks it like everything else.

## North star

A small command line tool for one person with two bank accounts. They download the CSV files their banks offer, run one
command, and see per month what they spent on what. Nothing leaves their computer.

## 1. People and problem

- **1.1** The owner alone uses it first: somebody who works with Node and a terminal every day and has accounts at two banks.
- **1.2** The two banks export different CSV files, so the spending of a month cannot be seen in one place without work by hand. (assumed)
- **1.3** It is free and for own use. Nobody pays.
- **1.4** Later perhaps a few friends who also use a terminal. They are no reason to add anything to the first version. (assumed)

## 2. First version

- **2.1** With the exports of both banks and a few rules in a file, one command prints a table of the spending per category for each month.
- **2.2** It works when the owner uses it for a real month of both banks and the sums agree with what the banks show. (assumed)

## 3. Quality and constraints

- **3.1** It runs in a terminal on the owner's computer; output and messages are in English. (assumed: English)
- **3.2** Node, without dependencies if that can be avoided. Tests with Node's own test runner. The owner reads and writes Node every day.
- **3.3** Bank data is private: it stays on the owner's computer, and real exports never get into the repository. No law beyond that is known.
- **3.4** Nothing may cost money.
- **3.5** Production quality from the first release: clear errors, tests, correct sums to the cent.
- **3.6** Plain, readable terminal output; no look of its own is wanted. (assumed)
- **3.7** One person with agents builds it. Commits on the owner's computer are agreed; nothing is pushed, and there is no GitHub repository for now.
- **3.8** None known.
- **3.9** Small: few features, little code, few steps to use it.

## 4. What it must not become

- **4.1** It never connects to a bank.
- **4.2** It never sends anything anywhere: no cloud, no telemetry, no update check.
- **4.3** It needs no database server.
- **4.4** No budgeting suite: no accounts to keep, no double entry, no web page. (assumed)

## 5. Reading the bank files

- **5.1** It reads the CSV exports of the owner's two banks. They differ in separator, date format and decimal mark (point or comma), and in the names of the columns.
- **5.2** The column names are invented for the plan and the tests; the owner puts in the real ones later, without changing code. (assumed: without changing code)
- **5.3** For each file one line says what was read, so that the sums can be compared with the bank. (added 2026-12-24, from the research)

## 6. What it was spent on

- **6.1** Rules say what belongs where, such as "contains COFFEE -> eating out".
- **6.2** What no rule matches is still shown, so that nothing is missing from the sum. (assumed; confirmed 2026-12-24)
- **6.3** A rule can say that a booking is not spending, such as money moved between the two banks. A refund lowers its category; other money in has a line of its own. (added 2026-12-24, D02)
- **6.4** The bookings that no rule matched can be listed, so that the next rule is easy to write. (added 2026-12-24, from the research)

## 7. The result

- **7.1** A table for each month: what was spent on what.
- **7.2** The same as JSON, for the owner's own scripts.

## What the owner already knows

"I know there are tools like this, tell me quickly if one of them already does it, else go on." No tool was named.

## For the research

- The idea is public: yes, it is an ordinary kind of tool. Searches still use general words.
- Depth: "small please". Two short rows, then one agent for gaps and one critic.
