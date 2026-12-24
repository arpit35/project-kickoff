Status: complete

# Technology and versions: can it work with Node alone

As of: 2026-12-24. Everything that can change was read on this day. "Tried" means a one-off script on the owner's computer with
Node 26.12.0, and with 22.17.1 where that is said; the scripts were not kept.

## Answer in brief

- **Yes, it works with Node alone, no package at run time.** Two things are missing in Node and must be written: a small
  strict CSV reader and the table layout. Everything else is built in and stable, except the coverage report.
- **It should require Node 26.** Older lines cost the owner something real: 22.13 to 22.22.0 and 24.0 to 24.13.0 lose the
  euro sign and other characters in Windows-1252 files, and before Node 25 the permission model does not block the
  network, so §4.2 cannot be guarded. **This machine runs 22.17.1**, which has both faults.
- **The risky belief holds, if the entry can say enough.** Of 124 real formats that one open source tool describes with a
  few settings, 4 text exports needed code, and 4 were no CSV at all (XLS, PDF, HTML). But separator, date format and
  decimal mark are not enough: the entry also needs the sign convention, encoding, where the table starts, which rows
  to leave out, and columns by position for files without a header.
- **Money is counted in whole cents, read by a strict pattern.** That also makes a wrong decimal mark in the settings
  fail loudly instead of giving a wrong sum.
- **Three gaps in the vision make sums wrong even when every file is read correctly:** transfers between the owner's two
  accounts, exports that overlap in time, and income mixed into spending. Each needs a line in the plan. Pending or
  reversed rows are a fourth, solved by a setting.
- **Invented samples cannot prove §2.2.** The real check is the owner's own files, so the tool should print for every
  file what the owner can compare with the bank: rows read, rows left out and why, dates, money in, money out.

## 1. What must be true, and does it work today?

**Takeaway.** Nothing here is impossible or hard. The danger is a sum that is wrong without a message.

| Vision | What it needs | Verdict | Evidence | Better way |
|---|---|---|---|---|
| §3.2 Node, no dependencies | arguments, files, text decoding, tests in Node | feasible | section 2 | Own CSV reader and table; nothing else is missing |
| §5.1 two differing files **(carries the product)** | one settings entry describes a file | feasible with changes | section 6 | More settings than the three the owner named |
| §3.5 correct to the cent **(carries the product)** | whole cents, strict reading of amounts | feasible | section 4 | Unreadable amount = error with file and line, never 0 |
| §2.2 sums agree with the bank | no row lost, doubled or misread | feasible with changes | sections 5 and 6 | A summary line per file; rules for transfers, overlaps, pending rows |
| §4.2 never sends anything | a guard, not only a promise | feasible on Node 26 | section 2 | Start and test under `--permission` |
| §5.2 names changed without code | settings outside the code | feasible | section 6 | Find the header row by the column names, not by a line number |
| §6.1 rules by text | text comparison | feasible | section 6 | Ignore case and runs of spaces; the first matching rule wins |
| §7.1, §7.2 table and JSON | output | feasible | sections 2 and 4 | Own table; amounts in JSON as whole cents |

## 2. What Node has built in

**Takeaway.** All that is needed is there. Two built-in things are not good enough: `console.table`, and the network guard
before Node 25.

- **Arguments:** `util.parseArgs` is no longer experimental since Node 20; unknown options are an error by default
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/util.md). Tried: `--jsn` gives
  `ERR_PARSE_ARGS_UNKNOWN_OPTION`, which the tool should turn into one plain sentence.
- **Text encodings:** `TextDecoder` reads UTF-8, UTF-16 and Windows-1252; `iso-8859-1` and `latin1` are other names for
  Windows-1252; it removes a byte order mark by default, and `fatal: true` throws on invalid bytes
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/globals.md). Tried: `Buffer.toString('utf8')` keeps the
  mark, so the first column name would not match; `Buffer.toString('latin1')` turns the euro byte 0x80 into a control
  character. So: always `TextDecoder`, never the encoding argument of `readFile`.
- **A bug that hits this product:** Windows-1252 bytes 0x80 to 0x9F, the euro sign among them, decode to control characters
  from 20.18.3, 22.13.0 and 24.0.0 on [verified](https://github.com/nodejs/node/issues/59515). Fixed in
  22.22.1 [verified](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V22.md), 24.13.1
  [verified](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V24.md) and 25.4.0
  [verified](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V25.md). Tried: wrong on 22.17.1, right on 26.12.0.
- **Colour:** `util.styleText` is stable and respects `NO_COLOR` and output that is not a terminal
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/util.md).
- **Table:** `console.table` always adds an index column [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/console.md);
  tried: it also puts quotes round text. Own columns with `padEnd` and `padStart` are a few lines.
- **Tests:** `node:test` is stable. **Coverage is still marked experimental**, and so are its thresholds, which end the
  run with exit code 1 [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/test.md). Tried: a line threshold
  works; with `--test-coverage-include-all` a file that no test loads shows 0% lines but 100% functions, so the threshold
  must be on lines.
- **TypeScript:** files run directly by stripping the types, stable since 24.12 and 25.2. Node does not check the types,
  rejects syntax such as `enum`, and refuses TypeScript below `node_modules`
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/typescript.md).
- **Permission model:** `--permission` is stable. It blocks files, child processes, workers and add-ons unless allowed;
  network blocking came with 25.0.0, and its switch `--allow-net` is marked "active development"
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/cli.md). It is a "seat belt" for trusted code, not a wall
  against malicious code [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/permissions.md).
  - Tried on 26.12.0 with `--permission --allow-fs-read=*`: reading files and own modules works; writing a file, starting
    a process, name lookup, a socket and `fetch` all fail with `ERR_ACCESS_DENIED`. On 22.17.1 the same flags let
    `fetch` and sockets through.
  - An attempt that the code swallows can still be seen: Node reports it on the diagnostics channel
    `node:permission-model:net` (tried; described in the same document).
- **Formatter and linter:** none; `node --check` only checks syntax
  [verified](https://github.com/nodejs/node/blob/v26.x/doc/api/cli.md).
- **CSV, TOML, YAML:** no such module in the list of built-in modules of 26.12.0 (tried with `node:module`).

**What follows from it.** The program's first line can be `#!/usr/bin/env -S node --permission --allow-fs-read=*`, so every
real run is guarded without the owner typing anything. On Windows, npm's start script copies the arguments of that line
[verified](https://github.com/npm/cmd-shim/blob/main/lib/index.js); an installed command was not tried. One test that runs
the program under these flags and listens for network attempts proves §4.2. With this guard the tool never writes files:
JSON goes to standard output and the owner redirects it. `[inferred]`

## 3. The CSV reader

**Takeaway.** Write it: it is small, and strictness is the point. A package would save little and does not solve the parts
that go wrong.

- RFC 4180: fields may be quoted; a separator, a line break or a quote inside a field requires quotes; a quote inside is
  doubled; spaces belong to the field; the last line break is optional
  [verified](https://www.rfc-editor.org/rfc/rfc4180.txt).
- hledger, a mature tool for this job, accepts only valid CSV in this sense, with any single separator
  [verified](https://github.com/hledgerorg/hledger/blob/main/hledger/hledger.m4.md).
- Tried: a reader of about 35 lines passed separator, doubled quote and line break inside quotes, no final line break, an
  empty last field, blank lines, all three kinds of line ending and preamble lines with fewer fields; it refused a quote
  that is never closed and text after a closing quote, with the line number.
- The package it replaces: csv-parse 7.0.3, 2026-09-25, MIT, no dependencies [verified](https://registry.npmjs.org/csv-parse).
  Its documentation names no Windows-1252 support and skips a preamble only by line number
  [verified](https://csv.js.org/parse/options/).

**What the reader must do.** `[inferred]` from the above and section 5
1. Decode the whole file first, then split, as in RFC 4180. Keep the line number of every record for messages.
2. Let rows before the table have any number of fields. After the header, a row with another number of fields is an error,
   unless a setting says to leave it out.
3. Keep a quote in the middle of an unquoted field as text (`BOB"S BAR`).
4. An unclosed quote is an error that names the line where it began, else it silently swallows the rest of the file.

## 4. Money

**Takeaway.** Turn the text into whole cents without passing through a decimal number, and refuse what does not fit exactly.

- Tried: `0.1 + 0.2` is not `0.3`; `8.2 * 100` is `819.9999999999999`; 100,000 times 0.10 added as decimal numbers gives
  `10000.000000018848`, as cents exactly `10000.00`. `parseFloat('1.234,56')` gives `1.234` without an error.
- Cents in an ordinary number are exact up to about 90 trillion whole units (tried), so `BigInt` is not needed.
- **A warning from practice:** one importer turns every comma into a point and keeps the last one as the decimal mark, and
  reads anything it cannot parse as 0.0 [verified](https://github.com/bank2ynab/bank2ynab/blob/develop/bank2ynab/dataframe_handler.py).
  `1,234` becomes 1.23, and a broken amount disappears from the sum without a word.
- hledger asks for an explicit decimal mark as soon as a file has thousands separators, and treats a leading `+` and an
  amount in brackets as signs [verified](https://github.com/hledgerorg/hledger/blob/main/hledger/hledger.m4.md).
- Real amounts carry a currency: `-10,80 €` and `5.000,01 EUR`
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/tests/test_credit_v2.py). Thousands are separated by
  point, comma, apostrophe, or two kinds of non-breaking space, and Swedish uses the real minus sign U+2212 (tried with
  `Intl.NumberFormat` for seven countries).
- Tried: a strict pattern (digits, thousands only in groups of three, decimal mark only as set, at most two decimals)
  against 85,716 comma amounts read with the wrong setting "point": none was accepted. **So the setting checks itself.**
- Amounts may have one or no decimals: `10.0`, `5`, `126` in one real sample
  [verified](https://github.com/hledgerorg/hledger/blob/main/examples/csv/banking/bankofireland-checking.csv).

**What follows from it.** Four sign conventions occur: one signed column; two columns, money out and money in; one unsigned
column plus a column that says the direction; one column where spending is positive (cards). An empty amount is an error in
the first case and normal in one of two columns in the second. Dates are read by the pattern in the settings and checked;
`new Date('03/04/2026')` means 4 March (tried) and must not be used. Print and write amounts from cents. `[inferred]`

## 5. How real bank exports differ

**Takeaway.** They differ in more ways than the vision names. Count of the 124 formats in the settings file of bank2ynab,
an open source converter (MIT, last change 2026-09-04), counted by script on 2026-12-24
[verified](https://github.com/bank2ynab/bank2ynab/blob/develop/bank2ynab/data/bank2ynab.conf).
They come from users of 23 countries and seven services; some are years old, so read them as variety, not as shares of today's banks.

| What differs | Found |
|---|---|
| Separator | comma 65, semicolon 56, tab 2, vertical bar 1 |
| Lines to skip at the top | none 20 (no header at all), one 77, two to thirteen 27 |
| Lines after the table | 10 formats, one to fourteen lines |
| Date | 18 patterns; `DD.MM.YYYY` 27, `YYYY-MM-DD` 20, `DD/MM/YYYY` 18, `MM/DD/YYYY` 13; month names 7, with a time 5, without a year 1 |
| Amount | separate columns for in and out 23; only a column where spending is positive 8; a column for the direction 8, such as `Af`/`Bij`, `C`/`D`, `H`/`S` |
| Needed code of its own | 8: two XLS files, one PDF, one HTML in disguise, and 4 text exports (transactions over several lines 3, payee hidden in a memo 1) |

Single banks, from the source or the tests of importers:

- **A preamble whose length changes.** One bank writes account, period and balance above the table, and sometimes one more
  line about the sorting. The file is ISO-8859-1, and the column name `Währung` occurs twice
  [verified](https://github.com/siddhantgoel/beancount-ing/blob/main/tests/test_ec_importer.py)
  [verified](https://github.com/siddhantgoel/beancount-ing/blob/main/beancount_ing/ec.py).
- **The format changes.** Another bank had ISO-8859-1, semicolon and `DD.MM.YYYY` until 2023, then UTF-8 with a byte order
  mark, other column names and `DD.MM.YY`, and since then both comma and semicolon
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/beancount_dkb/extractors/ec.py)
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/CHANGELOG.md).
- **Pending and reversed rows.** One bank lists pending payments first, with a word in the date column
  [verified](https://github.com/hledgerorg/hledger/blob/main/examples/csv/banking/nordea.rules). For another, the importer
  drops every row whose `State` is not `COMPLETED`
  [verified](https://github.com/mlaitinen/ofxstatement-revolut/blob/master/src/ofxstatement/plugins/revolut.py).
- **Runs of spaces in the text:** `LODGMENT       529898` (the sample with one or no decimals above).
- **Encoding:** one converter tries UTF-8 and falls back to ISO-8859-1
  [verified](https://github.com/hamvocke/dkb2homebank/blob/master/dkb2homebank.py). Tried: Windows-1252 text with
  umlauts, accents or a euro sign was refused as UTF-8 in all five samples, so this order is a sound default. UTF-8 read as
  Windows-1252 gives no error, only `MÃœLLER`, so never the other way round.

**Two sample banks for plan and tests.** `[inferred]` All names and amounts invented, no real bank named.

| | Bank A | Bank B |
|---|---|---|
| Encoding, separator, line ends | Windows-1252, `;`, CRLF | UTF-8 with byte order mark, `,`, LF |
| Above and below the table | account, period and balance lines, a blank line; one total line below | header in line 1; nothing below |
| Date, amount | `DD.MM.YYYY`; one signed column, `-1.234,56` | `YYYY-MM-DD`; columns for money out and in, `1,234.56`, one of them empty |
| Traps | umlaut and euro sign in names, runs of spaces, newest first, one column name twice | comma, doubled quote and a line break inside quotes, a pending row, a refund |
| Together | a transfer from A to B in both files; two equal coffees on one day; a second export of A that overlaps the first | |

Small extra files for what neither has: no header, a direction column, spending positive, tab.

## 6. Is one small settings entry per bank enough?

**Takeaway.** Yes for a text export, no matter which. The entry needs about ten possible settings, of which a normal bank
uses five or six.

- For: 120 of the 124 formats above are plain settings or are not CSV; only 4 text exports needed code. Three of those four
  have transactions spread over several lines [verified](https://github.com/bank2ynab/bank2ynab/tree/develop/bank2ynab/plugins).
- Against: that tool states file name, separator, lines to skip, list of columns, date format and direction column for each
  bank, and it guesses encoding and decimal mark. hledger's rules have a setting each for separator, encoding, lines to
  skip, date format and decimal mark, and conditions to skip rows
  [verified](https://github.com/hledgerorg/hledger/blob/main/hledger/hledger.m4.md).

**Proposed entry.** `[inferred]`

| Setting | Values | Needed |
|---|---|---|
| name, separator, date pattern, decimal mark | `YYYY MM DD YY` with any signs between them, a time after it ignored; `.` or `,` | always |
| columns: date, text (one or several), amount | the name in the header; or a position when the file has none | always |
| money out and in, instead of amount | two column names | one of the four sign conventions |
| direction column with its word for "out"; or "spending is positive" | | the other two |
| only rows where a column has a value | such as `State` = `COMPLETED` | when the bank exports pending rows |
| encoding | default: UTF-8, else Windows-1252 | seldom |

Not in the first version: month names, dates without a year, XLS, PDF, transactions over several lines. The tool says so
when it meets one.

**Things that follow and make it smaller.** `[inferred]`
- **Find the header by its names**, as the importer for the bank whose format changed does: the first row that holds all
  named columns. No line count, a changing preamble does no harm, and the tool can tell which bank a file is from. No
  match, or two banks that match: an error that lists the names it looked for. A name in use that occurs twice: an error.
- **After the table**, a row that has no valid date is an error, unless it is one of the last rows; then it is named in the
  summary as left out. Nothing is skipped in silence.
- **Rules file:** JSON has no comments and no trailing comma, and its error messages do name line and column (tried). For
  a list the owner edits every month, plain lines such as `COFFEE -> eating out` with `#` comments are easier and need few
  lines of code. Settings for the banks can stay JSON: they are written once.
- **Matching:** ignore case, treat runs of spaces as one, normalise to NFC (tried: `CAFÉ` in its two Unicode spellings does
  not match otherwise). bank2ynab does "case-insensitive substring; first match wins"
  [verified](https://github.com/bank2ynab/bank2ynab/blob/develop/bank2ynab/data/bank2ynab.conf).

**Three gaps that make correct reading give wrong sums**
- **Transfers between the two accounts.** In both files the same money is once an expense and once an income
  [reported](https://github.com/firefly-iii/firefly-iii/discussions/4447). hledger's advice: let one of the rules skip it
  [verified](https://hledger.org/faq.html); a card importer got an option to ignore the monthly settlement
  [verified](https://github.com/siddhantgoel/beancount-dkb/blob/main/README.md). Proposal: a rule can say "not spending"
  (`TO SAVINGS -> ignore`), and the total left out is shown. `[inferred]`
- **Overlapping exports.** Equal rows are not always doubles: YNAB numbers payments of the same day and amount 1, 2, …
  [verified](https://cdn.jsdelivr.net/npm/ynab@4.1.0/dist/models/NewTransaction.d.ts). Proposal: two equal rows in one
  file are two payments; across files of the same bank the larger count is taken, not the sum. No memory, no state file.
  `[inferred]`
- **Income and refunds.** The vision says "spent". Proposal: a refund lowers its category; money in without a rule is shown
  on its own line and never mixed into spending. `[inferred]`

## 7. Versions and dependencies

**Takeaway.** Node 26, no package at run time, at most one for development.

| Part | Version | Released | Supported until | Licence | Source |
|---|---|---|---|---|---|
| Node 26 "Lithium", active LTS | 26.15.1 | 2026-12-17 | 2029-04-30 | MIT text | [schedule](https://github.com/nodejs/Release), [versions](https://nodejs.org/dist/index.json), [licence](https://github.com/nodejs/node/blob/v26.x/LICENSE) |
| Node 24 "Krypton", maintenance | 24.24.0 | 2026-12 | 2028-04-30 | same | same |
| Node 22 "Jod", maintenance | 22.24.0 | 2026-12 | **2027-04-30** | same | same |
| Biome, development only | 2.6.11 | 2026-12-12 | not stated | MIT or Apache-2.0 | [registry](https://registry.npmjs.org/@biomejs/biome) |

- Node 27 is an alpha line; from it on there is one line a year [verified](https://github.com/nodejs/Release).
- Biome 2.6.12 is two days old, so 2.6.11. Biome formats and lints JavaScript, TypeScript, JSON and Markdown in one tool
  [verified](https://github.com/biomejs/biome/blob/main/packages/@biomejs/biome/README.md) and has no dependencies except its
  own binary for the system. Prettier 3.10.3 is a formatter only [verified](https://registry.npmjs.org/prettier); ESLint 10.17.0 brings 30
  direct dependencies [verified](https://registry.npmjs.org/eslint).
- `engines` in `package.json` only warns unless the user turned on `engine-strict`
  [verified](https://github.com/npm/cli/blob/latest/docs/lib/content/configuring-npm/package-json.md). The program should
  check the version itself and say so in one sentence, because an older Node gives wrong characters, not an error.
- `npm link` in the project folder puts the command on the path as a link to that folder
  [verified](https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npm-link.md): one step, nothing published.

**Default stack.** Web app, API, database, cache, files, sign-in, telemetry, containers: left out (§3.9, §4.2 to §4.4).

**Approved-dependency proposal**

| Name | Used for | First needed in | Licence | Instead of |
|---|---|---|---|---|
| none | running the tool | | | csv-parse, a table package, an argument package, a date package |
| `@biomejs/biome` 2.6.11, development only | one format and basic mistakes found | the project's set-up | MIT or Apache-2.0 | Prettier plus ESLint |

**Decisions to put to the owner**
1. **A development tool, although §3.2 says "without dependencies"?** Biome (recommended: it never runs with the tool, and
   agents write the code), or nothing and only `node --check`.
2. **JavaScript or TypeScript?** Plain JavaScript modules (recommended: nothing to install, no build, small code). TypeScript
   runs too, but only a second development package, `typescript`, would check the types.
3. **Transfers, income and refunds:** as proposed in section 6 (recommended), or show every booking and let the owner read it.

Everything else takes the recommendation: Node 26 only, own CSV reader, whole cents, header found by name.

**Not found.** A guarantee from any bank that its export format stays. No spike is needed: what reading left open was tried.

## What this means for the plan

| Vision bullet | Keep, change, add or drop | Why | Evidence |
|---|---|---|---|
| §3.2 | Keep, with "Node 26 or newer" | Encoding bug and missing network guard in older lines | section 2 |
| §2.2 | Add: a summary per file (rows read, left out and why, dates, in, out) | Without it nobody can compare with the bank | sections 4 to 6 |
| §3.3 | Add: ignore the folder for real exports in git, invented samples only in the repository; the secrets scan does not know bank data | Real files are needed for §2.2 and must stay outside | `[inferred]` |
| §3.5 | Keep: an unreadable amount, date or row stops with file and line | A silent 0 is the known fault of this kind of tool | section 4 |
| §4.2 | Keep, and prove it: run and test under `--permission` | Cheap, and stronger than a promise | section 2 |
| §5.1 | Change: also sign convention, encoding, preamble, rows to leave out | These differ from bank to bank too | sections 5 and 6 |
| §5.2 | Keep; columns by name, or by position without a header | 20 of 124 formats have none | section 5 |
| §6.1 | Add: a rule can say "not spending" | Transfers between the two accounts | section 6 |
| §6.2 | Keep, and show money in on its own line | Else salary hides spending | section 6 |
| §7.2 | Keep: whole cents, field names that say so, to standard output | Exact, and the tool never writes files | sections 2 and 4 |
| new | Add: overlapping exports of one bank are not counted twice | A second download is normal | section 6 |

**For the owner's actions list:** install Node 26 (the owner has 22.17.1); put the real column names in and compare one
real month with the bank (§2.2), which no agent can do.

## Could not be read

- `docs.firefly-iii.org`: refuses automated reading (403). Its remarks on bank files are not used here.
- `api.ynab.com`: the page is built in the browser and came back empty; the type file of YNAB's own package was read instead.
