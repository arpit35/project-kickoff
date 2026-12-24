# Brief: platform, infrastructure and running cost

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** Where this can run, what that costs when it is small and when it grows, and how to stay free to move.

**Output.** `research/research_notes/platform.md`

**Read first.** `technology.md`, and section 3 of the vision brief.

## Questions

1. **What must run?** The smallest set of parts for the first version, such as web files, an API, a database, files,
   jobs, sign-in, email. Leave out what the first release does not use.
2. **Where could it run?** Compare the kinds that could fit with current prices, for example one small server, a
   managed container platform, a large cloud, or no server at all. For each: setting up, patching, backups, regions,
   scaling to zero, leaving again.
3. **What does it cost?** Work out the cases that matter for this product: nobody uses it, the first users, and the
   size the owner hopes for. Show the arithmetic and each price with its date. Which part grows fastest? Storage,
   traffic out, AI calls and email are the usual surprises.
4. **What does each outside service lock in?** Prefer what several providers offer in the same form, such as
   containers, Postgres, the Redis protocol, S3 storage, OpenID Connect, SMTP or OTLP, as far as the product needs it.
   For everything else name the way out.
5. **What is free or cheap enough to begin with**, and what happens on the day the free limit ends?
6. **What must work before the first real user?** Backups that were restored once, monitoring, alerts, a spending
   limit, a way back from a bad release.
7. **What does continuous integration cost** at this project's size, and which machines does it need?

## In the note as well

One recommended set-up for the start and one for growth, the monthly cost of each case, and a list of what needs an
account, a card or a domain. The owner provides those at the end; until then everything runs on local stand-ins. Do
not create any account.
