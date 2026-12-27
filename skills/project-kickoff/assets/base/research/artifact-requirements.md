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
| Words of the trade it keeps | none | `data-keep="milestone release"` there: words this owner uses themselves stay as they are |
| A forecast | none | `data-forecast` in `artifact/index.html`, after the owner's yes ([how](artifact/UPDATE.md)) |
| Who may see it | the owner, from disk | asked before anything goes online |

## What it shows

1. **Overview.** The project in plain words; what waits for the owner today, on top, and what can wait, folded; where the
   project stands; the choices only they can make, the one that is needed first on top; how it will look, in a few of its
   screens; what each release brings; the plan in numbers; what has been built, in a user's words; what the research changed
   in the owner's plan; which points of their brief are left for later, and why; how to review.
2. **Research.** Every gap in plain words first, then its evidence, how sure it is, the recommendation, the other ways to
   answer it, what it costs to ignore it, and the critic's verdict. Every topic the same way, with its full notes in a fold.
   The head to head of competitors and this plan. A card for each competitor, the one closest to this plan first.
3. **Product.** Every area with its purpose and its screens. **Every screen**: its picture, wide and on a phone, in each
   state, as drawn and later as built; the plan of its parts; then its features, by the part they stand in. A screen without
   a picture says so, with the reason and the slice that draws it, and they all stand on one list. Every feature with what,
   why, the plain version, an example, behaviour, states, acceptance criteria and what it depends on, and whether it was the
   owner's idea or a suggestion. What is not part of this build, with its reason, in no count. The worked examples and the
   recommended flow, step by step with the screen, beside the order the owner had in mind. The project's own words.
4. **Decisions.** Every choice in plain words first, then its options, the recommendation, the reason and the owner's
   answer. The ones that need the owner on top, each with what waits for it. The log of what was decided on the way.
5. **Roadmap.** Releases, milestones and slices with their state and what proves each one; what each milestone lets a user
   do; what comes later, and what people do until then; what can start next, or which yes holds it; go or no-go and the
   owner's signature; follow-ups; the time the agents really took.
6. **Process.** How this project works, in the words of its own process file and settings; the way of a slice, with how many
   are where; the parts the product runs on and who calls whom; every step of the ledger.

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
- **No estimates.** Only measured time is shown. A forecast looks like a promise, so there is none unless the owner asks for
  it. Then it comes from measured slices alone, as a range, with their number and its date, and no agent ever sees it.
- **Drawn from data.** A picture is one of the design or of the product; a sketch follows from the places the plan gives.
  Nothing is guessed from a name, and what is missing is said.
- **Private.** No secrets, no addresses, no paths of somebody's computer. Nothing goes online without the owner's yes.
- **By itself.** It opens from disk, without a server or the internet, in light and dark, on a phone, with a keyboard and
  with a screen reader.
