Status: complete

# Ready tools, and what annoys the people who use them

As of: 2026-12-24. Every page below was read on this day. Nothing was installed or run: ratings rest on documentation
and source code. On the same day the critic checked statements of this note at their sources; each correction stands where the
old statement was and says so.

## Answer in brief

- **Yes, a ready tool already does §2.1: hledger.** By its manual it reads two banks with different separator, date
  format and decimal mark straight from the CSV files, sorts by text rules, prints category by month, gives JSON, and
  needs no journal, database or account. It is free and its newest release is from 2026-12-23.
- What it lacks for this owner is comfort, not function: accounting words, its own rules language, "rather large and
  verbose" JSON, a separate program that is not Node (§3.2), and a long command until an alias is set up.
- **So building Outgo is a choice, not a need.** The owner should decide that at the direction gate. The cheapest test
  is one real month through hledger with two small rules files (sketch in section 4).
- The closest small tool, ledgerly, fails on the main point: one run takes one bank profile, and its summary lists
  categories and months separately. No npm package found does the whole job.
- Research adds four things the brief does not say: **transfers between the owner's two banks count as spending unless
  they are taken out**; list what no rule matched; never guess a decimal mark; and say which file, line or rule is
  wrong.

## 1. Does a ready tool already do it?

**Takeaway.** Yes, hledger, by its documentation. No other tool found does all of it.

| Part of §2.1 and §4 | hledger | Evidence |
|---|---|---|
| Separator, date format, decimal mark, encoding per bank | Rules `separator`, `date-format`, `decimal-mark`, `encoding`, `skip`; also separate debit and credit columns | [verified](https://hledger.org/dev/hledger.html) |
| Two banks in one run | Several `-f` files are read as one; each CSV uses its own `.rules` file | [verified](https://hledger.org/dev/hledger.html) |
| Rules by text | `if WHOLE FOODS` followed by the category; shared rules through `include` | [verified](https://hledger.org/import-csv.html) |
| What no rule matches | Goes to `expenses:unknown` or `income:unknown` and stays in the sum | [verified](https://hledger.org/dev/hledger.html) |
| Category by month | `balance -M expenses`, one column per month, `-T` adds a row total | [verified](https://hledger.org/dev/hledger.html) |
| JSON | `balance` supports `-O json`; "Our JSON is rather large and verbose" | [verified](https://man.archlinux.org/man/hledger.1.en.txt) |
| No journal to keep | "Or run reports directly from the CSV": `hledger -f checking.csv bal` | [verified](https://hledger.org/import-csv.html) |
| All local | Reads local files. `hledger setup`, an optional check, makes one network request for the latest version. Corrected: it is not the only one. Since 2.0 `hledger get` runs download scripts the user wrote, and a `source` rule can run a command of the user; no network use is described for a report | [verified](https://hledger.org/hledger.html) |
| Plain rules, short command, small output (added by the critic) | `ifs` tables hold one rule for each line (`WHOLE FOODS \| expenses:food`), `--drop 1` hides the first part of a name in the table, an `[alias]` in the settings file shortens the command, `-O csv --layout=tidy` gives one flat row for each category and month | [verified](https://hledger.org/hledger.html) |
| Text encoding on Windows (added by the critic) | Takes the encoding of the system, which varies by region; the rule `encoding` sets it for a bank | [verified](https://hledger.org/install.html) |

**Not found.** What hledger says about an amount it cannot read: the CSV section is not exact on it. Corrected, a byte order
mark: the CSV section does not mention it, but since 1.9 it is ignored when the encoding of the system is UTF-8
[verified](https://hackage.haskell.org/package/hledger-lib-1.9/changelog).

## 2. Who does this today

Groups: **accounting in text files** (powerful, needs its vocabulary), **small command line tools** (one person's
project, close to the idea), **programs with a window** (more to keep), **general tools** (the substitute: the user
builds the rest). Stars are attention, not use.

### Accounting in text files

| Product | Link | For whom | What it does | State, last release | Price from | Why it matters to us |
|---|---|---|---|---|---|---|
| hledger | [site](https://hledger.org/) | Terminal users who like accounting | All of §2.1, see section 1 | Active: 2.0.1 on 2026-12-23 [verified](https://hledger.org/relnotes.html) (on GitHub at 02:14 UTC on 2026-12-24); 4,876 stars | Free, GPL-3.0 [verified](https://api.github.com/repos/simonmichael/hledger) | Already does it |
| Beancount | [docs](https://beancount.github.io/docs/importing_external_data/) | People who write Python | A bank needs a small Python importer; no automatic categories [verified](https://beancount.github.io/docs/importing_external_data/) | Not checked | Not read | Shows the cost of "a bank is code" |
| bea | [docs](https://beancount.io/docs/Solutions/import-bank-exports-cli) | Beancount users | Column map on the command line, `rules.toml`, first match wins, writes into a ledger [verified](https://beancount.io/docs/Solutions/import-bank-exports-cli) | Not found | Not found | Its rules file is close to §6.1 |
| reckon | [repo](https://github.com/cantino/reckon) | Ledger users | Turns CSV into a ledger, guesses accounts by learning [reported](https://rubygems.org/gems/reckon/versions/0.2.1) | 0.11.1 on 2025-03-05 [verified](https://rubygems.org/api/v1/gems/reckon.json) | Free, MIT | A converter, no report |
| into-ledger (fork) | [repo](https://github.com/cljoly/into-ledger) | Ledger users | CSV settings per account, suggests categories, asks in the terminal [verified](https://github.com/cljoly/into-ledger) | Date not shown | Free, licence not read | One settings entry per bank also there |
| Paisa | [import](https://paisa.fyi/reference/import/) | Ledger users who want a window | Templates turn CSV into a ledger [verified](https://paisa.fyi/reference/import/) | Not checked | Not read | Same idea, more to keep |

### Small command line tools

| Product | Link | For whom | What it does | State, last release | Price from | Why it matters to us |
|---|---|---|---|---|---|---|
| ledgerly (Go) | [repo](https://github.com/SciTee/ledgerly) | People with German banks | YAML profile per bank, ordered text rules, one clean CSV or JSON, short totals | All commits on 2026-06-01, 1 star, no release [verified](https://api.github.com/repos/SciTee/ledgerly) | Free, MIT | Closest in shape |
| whatsthedamage (Python) | [repo](https://github.com/abalage/whatsthedamage) | People with one bank; tested with K&H Bank | Pattern rules, sums by month and category, also a web page | Active: 0.99.0 on 2026-07-27, 1.0.0rc1 on 2026-10-07 [verified](https://pypi.org/pypi/whatsthedamage/json) | Free, GPL-3.0 | Has the table and an explain switch |
| clario (Python) | [PyPI](https://pypi.org/project/clario/) | Ledger users | YAML rules, totals per category, no months; needs columns `date`, `description`, `amount` [verified](https://pypi.org/pypi/clario/json) | 0.1.1 on 2026-08-10 | Free, MIT | Optional switch sends unmatched rows to an AI service, against §4.2 |
| banktamer (Python) | [PyPI](https://pypi.org/project/banktamer/) | People with Excel exports | Schema per bank, YAML patterns, months with totals; XLS and XLSX, CSV not mentioned [verified](https://pypi.org/pypi/banktamer/json) | 0.1.1 on 2026-04-15 | Free, MIT | Bank schema and rules kept apart, as planned here |
| sift (Go) | [listing](https://awesome.ecosyste.ms/projects/github.com%2Fadamtabrams%2Fsift-payments) | One household | One column map for all files, asks for unknown rows and stores the answer as a rule [verified](https://awesome.ecosyste.ms/projects/github.com%2Fadamtabrams%2Fsift-payments) | Last push 2025-03-25 | Free, licence not read | Asking instead of editing rules |
| my-expenses (npm) | [registry](https://registry.npmjs.org/my-expenses) | Node users | Bank CSV to a common CSV, merchant map in JSON, prints by month or category [verified](https://registry.npmjs.org/my-expenses) | 0.0.4 in 2021 | Free, ISC | The nearest in Node, not touched since |
| tidysum (npm) | [repo](https://github.com/danielabar/tidysum) | Node users | Writes JSON by year, month, category; input must already have categories [verified](https://github.com/danielabar/tidysum) | Date not shown | Free, MIT | A readable shape for §7.2 |
| abcli (Python) | [repo](https://github.com/john5f35/abcli) | One Australian bank | Rule book in YAML, month summary, needs a database [verified](https://github.com/john5f35/abcli) | Date not shown | Free, licence not read | Only one bank's format |
| flouz (TypeScript, Bun) | [repo](https://github.com/lfarci/flouz) | Terminal users | Categories by an AI service, local SQLite [verified](https://github.com/lfarci/flouz) | Date not shown | Licence not read; needs a token | Breaks §4.2 |

### Programs with a window

| Product | Link | For whom | What it does | State, last release | Price from | Why it matters to us |
|---|---|---|---|---|---|---|
| Actual Budget | [docs](https://actualbudget.org/docs/transactions/importing) | Households that budget | CSV import with delimiter, date format, in and out columns; decimal mark not mentioned on that page [verified](https://actualbudget.org/docs/transactions/importing) | Not checked | Not read | A budgeting suite, what §4.4 excludes |
| GnuCash | [FAQ](https://wiki.gnucash.org/wiki/FAQ) | People who keep accounts | CSV import; learns accounts from earlier choices [verified](https://wiki.gnucash.org/wiki/FAQ) | Not checked | Not read | Double entry, what §4.4 excludes |
| HomeBank | [wish](https://bugs.launchpad.net/homebank/+bug/1863814) | Households | Users ask for CSV profiles per bank: header rows, date and number format, column map; status "New", joined with an older wish [verified](https://bugs.launchpad.net/homebank/+bug/1863814) | Site did not answer | Not read | The same need, asked for at least since 2020 |
| BudgetBook (Python) | [repo](https://github.com/rottaca/BudgetBook) | Python users | YAML text rules, first match wins, bar charts by month and category in a local web page [verified](https://github.com/rottaca/BudgetBook) | Last push 2022-06-18 [verified](https://api.github.com/repos/rottaca/BudgetBook) | No licence given | Close in function, a web page |

### General tools: the substitute

| Product | Link | For whom | What it does | State | Price from | Why it matters to us |
|---|---|---|---|---|---|---|
| Spreadsheet, Excel with Power Query | [docs](https://learn.microsoft.com/en-us/power-query/combine-files-overview) | Everybody | Joins files "that have the same schema" [verified](https://learn.microsoft.com/en-us/power-query/combine-files-overview), so two banks need two queries; categories by lookup, months by pivot | Docs updated 2025-08-29 | Not read | What most people use |
| DuckDB (SQL on files) | [CSV docs](https://duckdb.org/docs/2.0/data/csv/overview.html) | People who write SQL | `delim`, `decimal_separator`, `dateformat`, `thousands`, `skip`, `encoding` (utf-8, utf-16, latin-1) [verified](https://duckdb.org/docs/2.0/data/csv/overview.html) | Docs for version 2.0 | Not read | One SQL file could do §2.1 `[inferred]` |
| Own script | [example](https://m-guseva.github.io/portfolio/BudgetOverview) | Programmers | Two banks, keywords, the rest asked in the terminal [verified](https://m-guseva.github.io/portfolio/BudgetOverview) | — | Free | The same job as Outgo, done by one person for themselves |
| General AI assistant | — | Everybody | Would have to be given the bank data | — | — | Out by §3.3 and §4.2 `[inferred]` |

## 3. Ended products

| Product | Lived | What it was | Why it ended | Evidence label |
|---|---|---|---|---|
| budget-cli (TypeScript, Node) | 2023 to 2025 | Imports CSVs of several banks, removes duplicates, sets categories, year report. The nearest relative in the owner's language | Not stated; archived, last push 2025-02-03 | [verified](https://api.github.com/repos/joshcanhelp/budget-cli) |
| into-ledger, the original | Until its fork took over | CSV to ledger with suggested categories | The fork says it appears unmaintained | [reported](https://github.com/cljoly/into-ledger) |

**What follows from it.** These tools are written by one person for their own banks and go quiet when that person has
what they need. For a tool with one user that is no warning; for somebody who relies on another person's it is.
`[inferred]`

## 4. The nearest ones

Ratings use the capabilities in `../../plan/competitor-matrix.json`.

### hledger

- **Praise:** an author who left a monthly spreadsheet because it did not show where the money went now rebuilds
  everything from the bank CSVs [reported](https://tylercipriani.com/archives/2024/10/).
- **Complaints:** a user finds a rule for every single payee "overkill"
  [reported](https://forum.plaintextaccounting.org/t/can-hledger-import-use-account-mappings-from-previous-transactions/84);
  a newcomer finds the rules files "a bit, erm, odd"
  [reported](https://forum.plaintextaccounting.org/t/getting-into-tracking-finances-with-hledger-and-tiller-need-help-with-csv-rules/299).
- **Corrected, no complaint:** "a bit unpleasant" in
  [issue 2172](https://github.com/hledgerorg/hledger/issues/2172). The maintainer opened the issue and quotes an answer from
  Reddit there without naming its author, who only imagines the feeling and says they never did it that way.
- **What they keep asking for:** the maintainer's own list has comparisons for dates and amounts, notes at the end of a
  line, keeping the original row, better examples [verified](https://github.com/simonmichael/hledger/issues/2534).
- **Price:** free. **Lacks for this owner:** Node; plain words instead of accounts; small JSON.

A trial would look like this. Put together from the manual, **not run**:

```text
# bank-a.csv.rules                      # common.rules
skip 1                                  if COFFEE
separator ;                              account2 expenses:eating out
date-format %d.%m.%Y
decimal-mark ,                          # the command
fields date, description, amount        hledger -f bank-a.csv -f bank-b.csv balance -M expenses -T
account1 assets:bank-a
include common.rules
```

| Capability id | Level | Note | Source |
|---|---|---|---|
| bank-file-settings | full | Rules file per bank | [manual](https://hledger.org/dev/hledger.html) |
| two-banks-one-run | full | Several `-f`, each with its own rules | [manual](https://hledger.org/dev/hledger.html) |
| bank-file-oddities | full | `encoding` and `skip`; byte order mark not mentioned | [manual](https://hledger.org/dev/hledger.html) |
| text-rules | full | Regular expressions; the last matching rule wins | [manual](https://hledger.org/dev/hledger.html) |
| unmatched-shown | full | `expenses:unknown` | [tutorial](https://hledger.org/import-csv.html) |
| rule-explain | partial | `print` shows each converted transaction with its category; no mention of which rule did it | [tutorial](https://hledger.org/import-csv.html) |
| own-transfers | full | A rule sends both sides to a transfer account, which is not under expenses | [thread](https://groups.google.com/g/hledger/c/-UjIWaRcKlU) |
| month-category-table | full | `balance -M` | [manual](https://hledger.org/dev/hledger.html) |
| json-output | full | Large and verbose by its own words | [manual](https://man.archlinux.org/man/hledger.1.en.txt) |
| local-only | full | Corrected: `setup` asks for the latest version; `get` and a `source` rule can run download commands of the user; none is described for reports | [manual](https://hledger.org/hledger.html) |
| no-upkeep | full | Reports straight from the CSV | [tutorial](https://hledger.org/import-csv.html) |

### ledgerly

- **Praise, complaints, wishes:** not found; 1 star, no open issues. Its author calls it a preprocessing step, not an
  accounting app [verified](https://github.com/SciTee/ledgerly).
- **Price:** free. **Lacks:** two banks in one run, category by month, JSON of the sums, a released program (none on its
  release page [verified](https://api.github.com/repos/SciTee/ledgerly/releases)).

| Capability id | Level | Note | Source |
|---|---|---|---|
| bank-file-settings | full | YAML: `delimiter`, `decimal`, `date_layouts`, `skip_rows`, `columns` | [profiles](https://raw.githubusercontent.com/SciTee/ledgerly/main/docs/profiles.md) |
| two-banks-one-run | none | One profile for all files of a run | [code](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/cli/convert.go) |
| bank-file-oddities | full | Byte order mark, Windows-1252, skipped rows | [code](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/parse/csv.go) |
| text-rules | full | `match` or `regex`; the first match wins | [rules](https://raw.githubusercontent.com/SciTee/ledgerly/main/docs/rules.md) |
| unmatched-shown | full | "Uncategorized" | [rules](https://raw.githubusercontent.com/SciTee/ledgerly/main/docs/rules.md) |
| rule-explain | partial | Every row is written with its category, without the rule | [readme](https://raw.githubusercontent.com/SciTee/ledgerly/main/README.md) |
| own-transfers | none | The summary adds up every transaction | [code](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/summary/summary.go) |
| month-category-table | partial | Two lists, by category and by month, not crossed | [code](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/summary/summary.go) |
| json-output | partial | Transactions only; the summary is text | [code](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/cli/summary.go) |
| local-only | full | Reads only the files it is given, by its own words | [readme](https://raw.githubusercontent.com/SciTee/ledgerly/main/README.md) |
| no-upkeep | full | CSV in, result out | [readme](https://raw.githubusercontent.com/SciTee/ledgerly/main/README.md) |

### whatsthedamage

- **Praise, complaints, wishes:** not found; 2 stars. **Price:** free.
- **Lacks:** a second bank without writing Python, several files in one run, JSON of the sums.

| Capability id | Level | Note | Source |
|---|---|---|---|
| bank-file-settings | none | Bank profiles are Python code | [readme](https://raw.githubusercontent.com/abalage/whatsthedamage/main/README.md) |
| two-banks-one-run | unknown | The command shows one file; nothing said about more | — |
| bank-file-oddities | unknown | Not described | — |
| text-rules | full | Regular expressions in `config.yml` | [repo](https://github.com/abalage/whatsthedamage) |
| unmatched-shown | full | Lands in "other" | [repo](https://github.com/abalage/whatsthedamage) |
| rule-explain | partial | `-v` helps to see why a category was given; a list of unmatched rows is not mentioned | [repo](https://github.com/abalage/whatsthedamage) |
| own-transfers | partial | Has a category "Transfer"; whether it counts in the totals is not said | [readme](https://raw.githubusercontent.com/abalage/whatsthedamage/main/README.md) |
| month-category-table | full | Groups by month, amounts by category | [PyPI](https://pypi.org/pypi/whatsthedamage/json) |
| json-output | none | Reports as HTML or CSV | [PyPI](https://pypi.org/pypi/whatsthedamage/json) |
| local-only | unknown | Runs on the own computer; network use is not described | — |
| no-upkeep | full | The command reads the CSV and prints | [PyPI](https://pypi.org/pypi/whatsthedamage/json) |

### Spreadsheet (Excel with Power Query)

- **Praise:** everybody has one, and it is set up once and then refreshed `[inferred]`.
- **Complaints:** CSVs "are not consistent between banks", and a refresh overwrites changes made by hand
  [reported](https://techcommunity.microsoft.com/discussions/excelgeneral/maintain-edits-to-spread-sheet-after-power-query-save--close/2128934).
  With the wrong region setting 31.7 was read as **317 in every row, without an error**
  [reported](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem).

| Capability id | Level | Note | Source |
|---|---|---|---|
| bank-file-settings | partial | A query per file format, with its own region setting, built by hand | [answer](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem) |
| two-banks-one-run | partial | Joins only files of the same structure; two banks need two queries | [docs](https://learn.microsoft.com/en-us/power-query/combine-files-overview) |
| bank-file-oddities | unknown | Not looked up | — |
| text-rules | partial | The user builds a lookup formula | [thread](https://techcommunity.microsoft.com/discussions/excelgeneral/spreadsheet-to-make-my-transactions-easier-to-share-with-my-accountant/3190124) |
| unmatched-shown | unknown | Depends on the own formula | — |
| rule-explain | unknown | Depends on the own formula | — |
| own-transfers | unknown | Depends on the own formula | — |
| month-category-table | full | Pivot table, built by the user | [thread](https://techcommunity.microsoft.com/discussions/excelgeneral/maintain-edits-to-spread-sheet-after-power-query-save--close/2128934) |
| json-output | unknown | Not looked up | — |
| local-only | unknown | Not looked up | — |
| no-upkeep | none | The workbook with its queries is what one keeps | [docs](https://learn.microsoft.com/en-us/power-query/combine-files-overview) |

## 5. What annoys people who do this with rules files and scripts

**Takeaway.** Not the sums. It is the rows that no rule catches, the bank formats, and errors that do not say where
the fault is. "Voices" counts the separate pages found, few on purpose; it is no survey.

| Pain | Who | Voices | How bad | Served today by | Vision bullet |
|---|---|---|---|---|---|
| Every new shop needs a rule; the same shop has many spellings or a number in its name | hledger, Python and forum users: [1](https://forum.plaintextaccounting.org/t/can-hledger-import-use-account-mappings-from-previous-transactions/84) [2](https://m-guseva.github.io/portfolio/BudgetOverview) [3](https://harrison.totty.dev/p/tcat) [4](https://beancount.io/forum/t/bank-import-automation-csv-workflows-and-tools/49) (4 may be a staged thread) | 4 | Annoys, every month | Learning tools; "contains" rules help with spellings | §6.1 |
| Some rows never fit a rule and stay manual | [1](https://dev.to/nicodev__/built-a-script-to-categorize-expenses-automatically-saved-3-hoursmonth-28mh) (about 15% of rows) [2](https://m-guseva.github.io/portfolio/BudgetOverview) [3](https://tylercipriani.com/archives/2024/10/) | 3 | Annoys | `expenses:unknown`; asking in the terminal | §6.2, only the sum; **the list of rows is not in the brief** |
| Each bank has its own format; the decimal comma goes wrong, once silently | [1](https://techcommunity.microsoft.com/discussions/excelgeneral/maintain-edits-to-spread-sheet-after-power-query-save--close/2128934) [2](https://m-guseva.github.io/portfolio/BudgetOverview) [3](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem) [4](https://bugs.launchpad.net/homebank/+bug/1863814) | 4 | Wrong sums | hledger's rules, ledgerly's profiles | §5.1; **"never guess" is not in the brief** |
| Setting up the bank and rules file is the hard part, its syntax is odd | [1](https://groups.google.com/g/ledger-cli/c/FvwvzKQ6JUo) [2](https://forum.plaintextaccounting.org/t/getting-into-tracking-finances-with-hledger-and-tiller-need-help-with-csv-rules/299) [3](https://github.com/simonmichael/hledger/issues/2382) | 3 | Blocks at the start | Built-in bank profiles | §3.9, §5.2 |
| An error in the rules file is reported as an error in the data, or at the wrong line | [1](https://github.com/simonmichael/hledger/issues/1087) [2](https://github.com/simonmichael/hledger/issues/2537), both closed since | 2 | Blocks | hledger. Corrected: the second was fixed, the first was closed as no bug (only with data from standard input) and documented | §3.5 |
| **A transfer between two own banks is in both files; what leaves one looks like spending** | [1](https://groups.google.com/g/hledger/c/-UjIWaRcKlU); budgeting apps have help pages for it, for example [Monarch](https://help.monarch.com/hc/en-us/articles/360048393292) (seen in search only) | 1 | Wrong sums | A transfer account or category | **not in the brief** |
| Telling new rows from known ones when exports overlap. Corrected: the thread is mainly about payments that hledger's check by date misses when they clear late; doubles come up when a bank changes its ids or the order | [1](https://groups.google.com/g/hledger/c/h5uuSLWsd9U) | 1 | Wrong sums | hledger's import skips what is older than the last import; ledgerly drops equal rows, also two real ones of one day [verified](https://raw.githubusercontent.com/SciTee/ledgerly/main/internal/merge/dedup.go) | **not in the brief** |
| One purchase belongs to two categories, or the shop sells everything | [1](https://groups.google.com/g/ledger-cli/c/FvwvzKQ6JUo) [2](https://dev.to/nicodev__/built-a-script-to-categorize-expenses-automatically-saved-3-hoursmonth-28mh) | 2 | Annoys | Nobody, from a bank file alone | not in the brief; leave it out |

**Small things they keep asking for:** separator as a setting
([closed wish](https://github.com/simonmichael/hledger/issues?q=is%3Aissue+label%3Acsv+sort%3Areactions-%2B1-desc)),
notes at the end of a rule's line ([open wish](https://github.com/simonmichael/hledger/issues/2534)), ready rules for
common banks ([open wish](https://github.com/simonmichael/hledger/issues/2382)), what to do with unmatched rows
([forum](https://beancount.io/forum/t/bank-import-automation-csv-workflows-and-tools/49)). Seeing why a row got its
category exists as a switch in whatsthedamage; nobody was found asking for it.

**Bullets without a pain found:** §7.2, JSON. People ask for numbers that a program can read
[reported](https://github.com/simonmichael/hledger/issues/1099), but nobody was found who misses a sum table as JSON.
It is the owner's own wish; the evidence neither supports nor speaks against it.

**Which rule wins.** The small tools take the first match (ledgerly, clario, bea, BudgetBook, abcli); hledger takes the
last. Top to bottom with the first match winning is what users will expect `[inferred]`.

**Left out on purpose, as the row says:** interviews, personas, the interview guide.

## 6. Dossier proposals

None. hledger is the only one that could change the decision, and a month of real files answers more than a dossier.
ledgerly and whatsthedamage are covered above.

## What this means for the plan

| Vision bullet | Keep, change, add or drop | Why | Evidence |
|---|---|---|---|
| North star, §2.1 | **Owner decides: use hledger, or build** | It does §2.1 by its manual. Reasons to build that remain: Node (§3.2), plain rules (§6.1), small JSON (§7.2), few steps (§3.9) | Section 1 |
| §6.2 | Change: also list the rows that no rule matched | The next rule is written from that list | Section 5 |
| §6.1 | Keep; decide that the first match wins | Five small tools do it so | Section 5 |
| §2.1, §2.2 | Add: a rule can mark a row as "not spending" (own transfers); decide what happens to income and refunds | Otherwise a move between the two banks shows as spending, and the check against the bank fails | [thread](https://groups.google.com/g/hledger/c/-UjIWaRcKlU) |
| §5.1 | Keep; add: decimal mark and date format are always set, never guessed; a value that does not fit stops the run | 31.7 became 317 without an error | [answer](https://learn.microsoft.com/en-us/answers/questions/5121324/import-csv-files-from-folder-problem) |
| §3.5 | Keep; make exact: an error names the file, the line and whether the data or the settings are wrong | Reported twice for hledger, fixed once | [issue](https://github.com/simonmichael/hledger/issues/2537) |
| §2.1 | Decide: two exports that overlap | Two equal rows can also be two real purchases, so do not drop them silently `[inferred]` | [thread](https://groups.google.com/g/hledger/c/h5uuSLWsd9U) |
| §4.4 | Keep | Every window program found brings what this bullet excludes | Section 2 |
| §7.2 | Keep, small and flat | hledger's is verbose; tidysum's year, month, category is readable | Section 2 |

## Could not be read

- reddit.com: refused; a thread there is quoted only through hledger's issue 2172. No mirror was used.
- homebank.free.fr: no answer. gnucash.org manual: one address gone, one no answer; its FAQ was read instead.
- towardsdatascience.com: 403.
- pypi.org project pages did not load; the same data was read from the PyPI interface.
- Seen only in search results and left out: extrack, bank-csv, bank2ynab, budget_book, gilt, KYSA, hledger-flow. By
  their summaries each is an Excel reader, a converter, a notebook or an add-on.
