# What the review page has to do

The owner should be able to judge the whole plan without opening a file of this repository, and later see how far it is.
This file says what they want from the page. Its look is in [artifact/theme.md](artifact/theme.md).

When the owner asks for something new on the page, write it here first, then build it. Otherwise the next session takes it
out again.

## For whom

The owner, who may not be a programmer. They read on a computer or a phone, in several sittings, and want to answer: Is
this what I meant? What did the research change, and why? What do I have to decide? What do I get first? How far is it?

## This project's choices

| Choice | Now | Change it in |
| --- | --- | --- |
| The page's name, after the project's | Blueprint | the `<title>` of `artifact/index.html` |
| Its colour | drafting blue | `--accent-from` in `artifact/src/tokens.css` |
| Language | English | `lang` in `artifact/index.html` for dates and numbers; the fixed words in `artifact/src/` |
| Its words | the project's: slice, milestone, validated | `data-words="plain"` in `artifact/index.html` says step, stage, checked, for an owner who builds no software |
| Who may see it | the owner, from disk | asked before anything goes online |

## What it shows

1. **Overview.** The project in plain words; what waits for the owner today, on top, and what can wait, folded; where the
   project stands; the plan in numbers; what has been built, in a user's words; what the research changed in the owner's
   plan; which points of their brief are left for later, and why; how to review.
2. **Research.** Every gap in plain words first, then its evidence, how sure it is, the recommendation, the other ways to
   answer it, what it costs to ignore it, and the critic's verdict. Every topic the same way. The head to head of
   competitors and this plan. A card for each competitor.
3. **Product.** Every area with its purpose and its parts, for a page as a rough sketch. Every feature with what, why, the plain
   version, an example, behaviour, states, acceptance criteria and what it depends on, and whether it was the owner's idea
   or a suggestion. The worked examples and the recommended flow.
4. **Decisions.** Every choice in plain words first, then its options, the recommendation, the reason and the owner's
   answer. The ones that need the owner on top. The log of what was decided on the way.
5. **Roadmap.** Releases, milestones and slices with their state and what proves each one; what each milestone lets a user
   do; what can start next, or which yes holds it; go or no-go and the owner's signature; follow-ups; the time the agents
   really took.
6. **Process.** How this project works, in the words of its own process file and settings, and every step of the ledger.

## What it lets the owner do

- Find anything: a search over the whole plan, filters for features and slices, and an address for every item.
- Say Keep, Change or Cut on a feature, go with a recommendation or choose otherwise, and add a note to either.
- Hand the review over without extra tools ([artifact/FEEDBACK.md](artifact/FEEDBACK.md)).

## Rules

- **True.** Every fact comes from the plan, the settings or the records, and the build stops when they do not fit together.
  The page invents nothing and has no numbers of its own.
- **Any size.** One release or ten, no areas yet or fifty: the page takes what is there. Where there is nothing yet, it
  says what will come.
- **Plain words first.** The short, simple version is on top; the detail is one click away.
- **No estimates.** Only measured time is shown. A forecast looks like a promise.
- **Private.** No secrets, no addresses, no paths of somebody's computer. Nothing goes online without the owner's yes.
- **By itself.** It opens from disk, without a server or the internet, in light and dark, on a phone, with a keyboard and
  with a screen reader.
