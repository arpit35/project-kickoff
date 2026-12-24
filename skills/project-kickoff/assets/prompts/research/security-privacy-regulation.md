# Brief: security, privacy and rules

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** What the law, the platforms and careful customers will ask for, so that it is planned from the start and not
repaired later.

**Output.** `research/research_notes/security-and-rules.md`

This is research, not legal advice. Say where a lawyer has to look, and what to ask them.

## Questions

1. **What data does the product hold**, about whom, and which of it is sensitive: health, children, money, place, work
   performance, messages, faces and voices? What could simply not be collected?
2. **Which laws apply**, given the users' countries in the brief? Read them at the source: privacy, consumer rights,
   labels and prices, accessibility, payments and tax, AI rules, rules of the trade (health, finance, food, education,
   employment). If the country is marked as assumed, say what would change in another one. For each: does it apply,
   from what size or date, and what must the product be able to do? Export, deletion, consent, records, notices. **A
   page or a shop has to say who runs it**, and more before the order button: name and legal form, address, contact,
   register and tax number, a responsible person. Take the list for this country from the law itself, not from a
   summary; it goes into the table below, so that it becomes a feature.
3. **What do app stores and platforms demand**: review rules, payment rules, data disclosures, content rules?
4. **What will business customers ask** before they buy: sign-in with their account, roles, an activity log, where
   data is stored, contracts, certificates? What is needed in the first year, and what is not?
5. **Who would attack it, and how?** The most likely cases for this product, for example stolen accounts, one customer
   reading another's data, uploads, links and embeds, abuse of free limits, prompt injection for AI features. The
   usual defence for each.
6. **What went wrong at others in this field?** Public incidents, fines, removed apps, and the cause.
7. **Does anything about studying or connecting to competitors create a risk?** Terms, trademarks, patents people talk
   about, licences of data and code.

## When the trade has rules of its own

Devices, medicine, aviation, payments and others ask for a product to be classified or approved, and some prescribe
how its software is made. This part can be a row by itself; then it comes first, because it can turn the whole plan.

1. **Is this product covered at all?** Quote the definition, and say which intended purpose or function decides it.
   What would the product have to leave out, or not claim, to stay outside, and is it still worth building then?
2. **Which class or level, and what decides it?** Name the one above and the one below, and which feature moves it.
3. **What does that ask of the way software is made?** Records, reviews and signatures, a trace from each requirement
   to its test, a risk file, rules for changes and for parts made by others, a named responsible person, an audit.
   What must exist from the first line of code, and what can be added later?
4. **What does it ask of the product?** Warnings, instructions, logs, accuracy that has to be shown, reports of
   incidents.
5. **What may be built, tested or shown before approval**, and to whom? Who approves, in which steps, at what
   published cost?
6. **How did others in the field classify themselves?** Public registers and their own documents, with what they left
   out to get there.
7. **What must a specialist answer** before the plan is final? Write each question so that it can be sent as it is,
   with the answer you expect and what changes if it is another.

## In the note as well

A table the plan can use:
`Requirement | Comes from | Applies when | What the product must do | Before which release | Label`. Put the points
that could stop the product first.
