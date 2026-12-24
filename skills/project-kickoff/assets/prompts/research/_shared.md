# Shared part of every research brief

You work on one row of the table in `research/research_notes/README.md` of the project. Your spawn message names the
row's id, the project's folder, your brief and your output file. Read in this order, then start:

1. `.claude/agents/market-researcher.md` in the project, unless you already run as that agent. It says how you work,
   what you never do and how you answer.
2. `research/00-vision-brief.md`: the owner's idea. Its bullets have numbers; cite them as §5.1.
3. `research/research_notes/README.md`: evidence rules, access rules, shape of a note, your row, and the section below
   the table with its focus.
4. Your brief, and the notes it names. When rows were joined, a name such as `users.md` or `technology.md` does not
   exist: the table says which file answers that track. The focus in your row comes before the brief's general
   questions when the two compete.

A row may name several briefs: then write one note that answers all of them, the first questions of each brief first,
and skip what does not touch a decision. Or it names only a part of a brief, such as one country or one kind of user:
then stay in that part. Where the focus says that another row answers a question, leave it there. Where a brief asks
for a list, take what decides something and stop there.

## How to search

- **Start from the user's problem, not from the owner's solution.** Use the words people use when they complain or ask
  for help, then the words of the trade.
- Search each question at least three ways: the problem, the category name, and "alternative to", "vs", "switched
  from" or "shut down" with a known product.
- Search in the languages of the countries in the brief, not only in English. Local products are often the real
  competitors.
- Put the current year next to words such as pricing, limits, deprecated, law. Look at the page's own date before you
  trust it.
- Follow a claim to where it began. Ten articles that quote one press release are one source.
- If you have a shell, it is not for the web: only the search and fetch tools open pages, as the access rules say.
  Commands that read this project's files are fine.

| To find out | Look in |
|---|---|
| What a product does | its documentation, changelog, public roadmap, public API reference |
| What it costs | its pricing page and its help pages about limits, billing and cancellation |
| What is wrong with it | one to three star reviews in app stores and review sites, its forum, its issue tracker, community threads that say "alternative" |
| Whether it is alive | the date of the last release, status page, blog, issue replies, job openings |
| Why a product died | its goodbye post, founders' write-ups, company registers, the last issues and forum threads |
| Whether people pay | public price tests, customers named by both sides, filings, marketplaces with sales numbers, people who sell a workaround |
| Whether a technique works | official documentation, release notes, known-issue lists, compatibility tables, a maintained example, a spike |
| What the law asks | the law or the regulator's own guidance, then a lawyer's summary to understand it |
| What is usual for owners like this one | their umbrella body, association, chamber or church: its guides, templates and tables |

## How much is enough

Your row has a size: `small`, `normal` or `deep`. "How much is enough" in `research/research_notes/README.md` says for
each when to stop and how many sources a claim needs. It counts more than the length of your brief: a brief lists what
could matter, the size says how much of it this project needs. Name what deserves more depth in your answer instead of
going there.

## Files

You write the one output file of your row, also when a brief names another, and nothing else, unless your brief asks
for a second file. Other agents work beside you: do not edit their notes; when you find something that belongs in one,
or speaks against one, put it in your answer.
