# Brief: competitor dossier

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** One competitor, understood well enough that the owner could explain it to an investor, and rated on every
capability. Your row names the product.

**Output.** `research/research_notes/competitors/<product>.md`, from the template in
`research/research_notes/competitors/README.md`.

**Read first.** The product's line in `competitors/long-list.md`; `capabilities` in
`research/plan/competitor-matrix.json`; the note on users and their pains, if it is there. Build on them, and correct
what is wrong: your reading is deeper, so where you disagree with the long list, yours counts.

## Questions

1. **What is it really?** Not the slogan. Walk through its documentation from the first visit to the result, and put
   that beside our vision.
2. **Where does it stop?** Limits, missing platforms, what users must do by hand, what costs extra.
3. **What do its users praise, complain about, and ask for again and again?** This is the most valuable part for the
   owner. Look at reviews, the forum and the issue tracker, and count how many independent people say the same.
4. **What does it cost** for the user in our brief, in a real case with real numbers?
5. **How strong is it?** Use and payment, team and money, speed of releases. Which way is it moving?
6. **Is it a danger to this vision, and could it become one?** What would it need to add, and does it have a reason
   to?
7. **What should we take, and what should we avoid?** Tie each idea to a bullet of the vision brief.

## Rules for the ratings

Every capability gets a row: a level, a note with specifics, and an https link unless the level is `unknown`. "None"
needs a place where you looked. Do not edit the JSON file: the synthesis collects the ratings of all dossiers, so that
two agents never write one file.

For a row that covers **ended products**, write one file `ended-products.md` with a short section for each: what it
was, how it ended, the cause and its label, what users lost, and the lesson. Then answer one question over all of
them: did they end because of the idea, the way they were run, or who bought them?
