# Intake: from the first message to a research plan (K0)

For the main session. K0 needs this file and [working-with-the-owner.md](working-with-the-owner.md), which says how to
ask. It ends when the owner has seen the vision brief in short and what you propose to research.

**The order is fixed: ask, research, find gaps, refute, recommend.** Until K3 is done you give no opinion on what the
product should be. If the owner asks for one earlier, say what you would guess and that nobody has checked it yet.

**Talk in the owner's language.** The project's files are in English, because agents, tools and later helpers expect
it, unless the owner wants another. If that is not theirs, say so once, because they have to read the reports.

## The questions

Take from the owner's first message, the repository and any linked file whatever is there. Ask only for the rest,
"always" first.

| Question | Ask it | Default for "you decide" | Goes to |
|---|---|---|---|
| What is it, and what can somebody do with it that they cannot do today? | always | none: without this there is nothing to research | North star |
| Who needs it first, what do they do today instead, and why is that not enough? | always | your best reading; not for the why, which only they know and which decides whether a ready tool would do | §1 |
| What is the smallest version that already helps one real person? | always | the shortest path from first visit to a useful result | §2 |
| What must it not become? | always | not a second version of the largest tool in the field | §4 |
| Is it sold, free, or internal? Who pays? | if not clear | undecided: the pricing track recommends | §1.3 |
| In which country are its first users? | when it meets the public or holds people's data: labels, prices, tax, accessibility and privacy depend on it | the country that language and currency point to. Say which and why, take the stricter rule where they differ, and ask again at the gate | §3.3 |
| Where does it run (web, phone, desktop, command line, library, a device), and in which languages do its users read? | if not clear | undecided: the users track looks where they are. The languages of that country | §3.1 |
| On which systems, browsers and screen sizes must it work? | no: say the default, and take what they correct | Windows, Linux and macOS; Chromium (Chrome, Edge), Firefox and WebKit (Safari); phones, tablets, laptops and desktops. Every milestone is tested on all of them, but WebKit never on Windows | §3.1 |
| Required or forbidden technology, and what the owner can run and read | if not clear | none: the default stack, checked by the stack track | §3.2 |
| Sensitive data, laws, contracts. Does the trade prescribe how software is made: signed reviews, kept records, a standard? | if people's data or a trade with rules is involved | collect as little as possible; the rules track checks the trade | §3.3, §3.8 |
| What may it cost to run? Is there a date or a budget of work that cannot move? | if not clear | as little as possible until there are users; no date | §3.4, §3.9 |
| How many people build it? Must somebody approve a change before it is on the default branch? | if not clear | one person with agents; changes go straight there | §3.7 |
| Which competitors, notes or earlier attempts exist? | once, optional | nothing yet | "What the owner already knows" |
| Look and feel; a landing page as well? | once, optional | undecided; the landing page is decided at K4 | §3.6, the `site` module |
| May the idea be named in searches? | when it sounds confidential | no: searches use general words | "For the research" |

**A date that cannot move** limits what goes into the first release: what does not fit waits for the next one. It is
never turned into estimates for agents. What you can say to the owner about it, and when:
[Time](working-with-the-owner.md#time).

Name, slug, branch and modules belong to `kickoff.json`; take a working title and the defaults if the owner has none.
The rest of that file, above all the modules and the `pieces` of Docker and CI, waits for K4, when the stack is chosen.

## The vision brief

In K0 you show it in chat, in at most fifteen lines: the north star, the first version, what it must not become, and
what you assumed. Take corrections before the first agent starts. The file is written in K1, once the scaffold has
placed its template at `research/00-vision-brief.md`. The template says how bullets are numbered and marked. Two
things it cannot do for you:

- **Write the owner's meaning, not your improvement.** A better idea waits for the research. If they named a way of
  building something, write it down as their wish; whether it works is a question for the technology track.
- **Leave nothing out.** A long message is split into bullets, a section for each area of the product, in the owner's
  words.

## Sizing the research

There is no normal amount and no preset. You decide it now, from this project, and again after every wave. Two
questions settle each track: **would its answer change a decision?** And **do we already know it well enough to bet on
it?**

| Track | Leave it out, or join it, when | Its own agent, or several, when |
|---|---|---|
| Existing code | the repository is empty | there is code; split by part when one agent cannot read it with care |
| Competitor long list | never left out; joined when hardly anyone is in the field, with a hard look at substitutes and ended products | the field is crowded |
| Users, jobs, pains | never left out; joined when it is one group the owner knows well: check their picture, do not draw it again | several kinds of users, each with its own job, or buyers who are not the users |
| Technology and feasibility | nothing is unusual: one row with stack and platform, which still asks whether the riskiest part works | a mechanism nobody has proven for this use: a row for each that carries the product |
| Market and category | an internal tool, or a field with hardly anyone in it | it is open whether there is room at all |
| Security, privacy, rules | no personal data, money or uploads, no trade with rules: one question in the technology row | regulated data or a regulated trade; split when countries or trades have their own law |
| Demand, pricing, model | nobody pays: one question about who carries the cost | it has to earn money |
| UX patterns and flows | nobody touches it directly, or the flow is obvious | people would choose it for how it feels to use |
| Platform and running cost | a library or a local tool | the place of the data or the bill decides something, or a platform can say no, such as an app store |
| Stack and versions | the stack is given: with technology, versions only | much is open |
| Distribution and launch | the users are already in the room. Note with it that the first public milestone tells them the new thing is there and how to switch | nobody knows how they would hear of it |
| Something this list lacks | | a file format, a device, a trade or a scientific method is the heart of the product |

**When one row may well end the project**, because a ready tool could do the job or a law could forbid it, it runs
first and alone. The others start only when it has not. So it also asks what an owner needs who ends there: which
duties they keep for people's data that lies in somebody else's tool.

Dossiers on single competitors are decided after the first wave. If a wrong direction would be costly, add second
opinions, and a spike before the plan; if it is cheap to change later, research little and learn from the first
version. What the owner knows already goes to the agents as known; check only what the plan rests on.

**A row is what one agent can read with care and still think about.** Join tracks when the same pages answer both or
each is small. Split one when its parts live in different sources. Never join a track with one that is meant to check
it.

**Each row gets a size**, `small`, `normal` or `deep`: when the agent stops, and how many sources a claim needs. The
meanings are in the project's `research/research_notes/README.md`. A small project may have one deep row, for the
thing it hangs on.

**Propose it to the owner** in the message that shows the brief: which rows, each with its reason; what you leave out,
and what stays unchecked because of it; how many agents that comes to, since they use up the owner's allowance; what
ends or changes it early. Ask whether they want it smaller or deeper: *keep it small* joins rows and drops those whose
answer only matters later, *go deep* splits rows and follows more open questions.

### Only the verdict

The short answer keeps the rows that could end the idea and leaves out all that only a plan needs:

- **Is it there already?** The long list and what its users complain about, with the ways people manage today, in one row.
- **What could stop it?** A row only when there is something to look up: people's data, a law, a part nobody has proven, a cost.
- The gaps in one run with the synthesis, and the critic. These two are never left out: an answer nobody attacked is an opinion.

The intake shrinks with it: ask what turns the answer and leave the stack, the accounts and the hosting for K4. At the gate say
in a sentence what was not looked at. When the owner goes on, the rows left out are run before K5, those first whose
answer could still change the direction; a critic reads what they add.

Two examples of the reasoning, not targets:

> **A lending list for one neighbourhood's shared tools.** One kind of user, whom the owner meets every week; known technology; easy to change. The real question is whether to build it at all. One small row joins long list, users and pricing: which ready-made tools are there, what do they cost, what annoys small groups about them, and what do they owe the neighbours whose names are in it? It runs alone. Only if no tool fits, a second joins technology, platform and rules. One agent for synthesis and gaps, then the critic. If a tool does fit, the kickoff may rightly [end there](research.md#when-the-answer-is-do-not-build-it).
>
> **Software that listens to a doctor's visit and drafts the record.** Health data, several countries, a crowded field, unproven accuracy, buyers who are not the users, and a mistake that harms people. Users are split into doctors and buyers, rules by country; speech accuracy is a deep row beside technology. After the first wave distribution is dropped, since clinics buy through known channels, and a deep dive on one approval rule is added.
