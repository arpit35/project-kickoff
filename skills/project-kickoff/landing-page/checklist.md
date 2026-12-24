# Launch checklist for the landing site

In the project it is `docs/design/site-checklist.md`. The milestone in which the site goes live works through it. Each line gets its evidence: a test, a file, a screenshot, a date. "Looks fine" is not evidence. **[owner]** marks what only the owner can do.

## The message

- [ ] The owner approved the words, and the page shows those words **[owner]**
- [ ] Every claim has a source in `docs/design/site-copy.md` and is true today, not after a later milestone
- [ ] Where the law limits what may be claimed (health, money, food): each claim approved by the person who answers for it **[owner]**
- [ ] No invented customer, number, rating, review or logo. Written permission for each real one **[owner]**
- [ ] Prices, limits and plan names are those of the product
- [ ] The five-second test: a stranger can say what it is, whom it is for and what to do next
- [ ] One main action with the same words everywhere, and it works for a new visitor from start to finish

## Every page

- [ ] Opened in every browser and size of the milestone's `matrix`, at 320 px, and on a real phone
- [ ] Complete without JavaScript
- [ ] Finished state with reduced motion; everything that moves by itself can be paused
- [ ] axe finds nothing; menu, dialogs and forms work by keyboard; focus is visible; readable at 200% zoom
- [ ] Contrast holds over pictures and video, in the lightest and darkest frame
- [ ] No dead link, no placeholder text, no picture without a decision about its alternative text
- [ ] The screenshots show the product as it is now, with no real person's data

## Speed

- [ ] The budgets of the Lighthouse configuration hold on the built site
- [ ] The main picture has its size set, loads first and does not fade in
- [ ] Hashed files are cached for a year, pages are not

## Search and sharing

- [ ] A unique title and description, a canonical address and a card picture on every page
- [ ] Each card tried in a real preview: a chat app and a social network
- [ ] Structured data parses and says only what the page shows
- [ ] `sitemap.xml` and `robots.txt` answer on the final domain; **no `noindex` is left in production**
- [ ] `www` or not, `http`, final slash: one address answers, the others redirect to it
- [ ] The site is registered with the search engines' webmaster tools **[owner]**

## Privacy, law, contact

- [ ] The privacy page describes what `docs/data-map.md` says, the site itself included
- [ ] Terms, legal notice and refund rules where the law of the seller's and the buyers' countries asks for them; read by a lawyer or accepted by the owner in writing **[owner]**
- [ ] No request to another origin, or each one is a recorded decision and named in the privacy page
- [ ] Nothing optional loads before consent where it is needed; refusing is as easy as accepting; Global Privacy Control is honoured
- [ ] Fonts, icons, pictures and libraries may be used this way; their licences are kept
- [ ] The published addresses receive mail; only role addresses; the form delivers, limits and reports errors
- [ ] Email from the domain is set up (SPF, DKIM, DMARC) when the site or the product sends any **[owner]**

## Technique

- [ ] `check-boundaries.mjs --machine` and `sync-tokens.mjs --check` pass
- [ ] The skill's `examples/` and `media/` are not in the repository or its history
- [ ] Headers and content policy measured on the deployed address, not read in the file
- [ ] Certificate valid and renewed by itself; HTTPS enforced
- [ ] A useful 404 page that answers with status 404
- [ ] Domain, host account and payment belong to the owner and are recorded in `research/delivery/owner-actions.md` **[owner]**
- [ ] Mail to the domain still arrives after its entries were changed; before a move of the nameservers all old entries were written down **[owner]**
- [ ] The way back was tried: the previous build is live again with one command
- [ ] An uptime check watches the home page and the main action

## The yes

- [ ] The owner has seen the final site on a preview, on a desktop and on a phone **[owner]**
- [ ] The owner says yes to publishing **[owner]**

## In the first days

- [ ] The live site gets the same browser run as the preview
- [ ] Search engines show the right title; the sitemap was read
- [ ] What visitors ask by mail goes into the questions section, in their words
- [ ] Which sentence made people act, and which one nobody understood: into `docs/design/site-copy.md`
