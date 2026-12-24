# Brief: competitor long list

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** Everyone who competes for these users, so that nothing important is missed later, and the list of
capabilities by which all of them will be compared. This track opens the most other work, so it runs first.

**Output.** `research/research_notes/competitors/long-list.md`. You also own `groups` and `capabilities` in
`research/plan/competitor-matrix.json` during this track.

## Questions

1. **Who does this today?** Direct products first, then products next door, open source, tools that big platforms give
   away, and local ones in the brief's countries.
2. **What do people use instead of a product?** A spreadsheet, a chat group, paper, an assistant or agency they pay, a
   general AI assistant. These are often the strongest competitors, so each gets a row too. **One row is always what
   somebody could put together tomorrow from general tools they already have**, such as forms, sheets, shared folders,
   calendars and chat groups, also when you find nobody who does it: how far does it get, and where does it stop?
3. **Who tried and ended?** Dead, archived, bought or changed products, as far back as their story still teaches
   something, each with the cause in a few words and how sure it is.
4. **Who is new?** Launched or funded lately, or a large product that just added this as a feature.
5. **How do they group?** Groups by approach or by user, with one sentence on what separates them.

## Structure of the file

- "Answer in brief", as in every note.
- One table for each group:
  `Product | Link | For whom | What it does | State, last release | Price from | Why it matters to us`. One line for
  each product. The list is long enough when new searches bring up only names that are on it. A product that no user
  of ours would ever choose is left out.
- "Ended products": `Product | Lived | What it was | Why it ended | Evidence label`.
- **"Dossier proposals"**: the products that really matter, ranked, each with the reason: users name it first, it is
  closest to our approach, it moves towards us, it sets the price people expect, or it is the substitute most people
  use. Say where two would teach the same, and say so when nobody deserves one.

## Capabilities

Derive them **from the vision brief**, not from what competitors advertise and not from memory: a list written without
the vision compares the wrong things.

- Go through the brief section by section, then add what nearly every competitor has and the brief does not. Take a
  capability when somebody would choose a product because of it, and leave out what tells no two products apart and
  nobody would miss. Every extra one must be rated, with a source, for every product. Group them so that a reader
  finds their way.
- Each has a stable `id` in lowercase with hyphens, a short `name`, a `group`, and a `definition` precise enough that
  two people would give the same rating.
- Write them into `groups` and `capabilities` of the JSON file and leave its other fields as they are.

**When your focus says that no dossiers are planned**, your file also holds a short section for each of the nearest
competitors: what users praise, complain about and ask for, the price, and a rating table like the one in the dossier
template.
