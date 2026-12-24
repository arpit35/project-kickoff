# Hosting the page

No host is the rule. Two questions decide, and both are asked before the framework is chosen: **where may the domain's settings live**, and **what has to answer when somebody opens the page or sends a form**. The site itself is a folder of files that can move, so a wrong host is soon put right. A wrongly moved domain can cost the owner their email.

Everything here was looked up on 2026-12-24. Look it up again on the day of the decision: free tiers and supported frameworks change.

## 1. The domain

Ask the owner: is there a domain, who looks after it, and what else hangs on it (email, an old website, a shop)? Then:

| Case | What it means | Hosts that fit |
|---|---|---|
| **It stays where it is**: email or an old site hangs on it, somebody else looks after it, or the owner would rather not touch it | Today's provider gets one entry: a CNAME that points `www` to the new host. All else stays as it is. Ask what happens to the bare address (`example.com` without `www`): some hosts take it with one more entry, for the others today's provider has to forward it, over HTTPS too | Netlify, Vercel or GitHub Pages, also for the bare address; Cloudflare Pages for `www` only; your own server; the web space the owner already pays for. **Not Cloudflare Workers** |
| **It moves, or is at Cloudflare already** | The nameservers are changed at the registrar; the registration itself stays there. First all entries are copied and compared, those for email above all (MX, SPF, DKIM, DMARC), and DNSSEC is switched off, or the domain may stop answering ([steps](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)). It can take up to 24 hours. The owner does it, or somebody who can put it back | All of them. On Cloudflare Workers requests for files are free without a limit |
| **There is none yet** | The host is free to choose, and the domain is bought in the owner's name. With most registrars both ways above stay open. Not with Cloudflare's own: a domain bought there has to keep Cloudflare's nameservers ([rule](https://developers.cloudflare.com/registrar/faq/)) | All of them. Until the domain is there, the host's free address serves for looking, with `noindex` |

Never move a domain only because a host asks for it. When the owner does not know what hangs on it, treat it as "it stays".

## 2. What has to answer

| The page | What it needs |
|---|---|
| Only informs | Files. Any host, and no adapter in the framework |
| Has a form, a waitlist, a booking | A service that takes it, one small function at the host, or an endpoint of the product's own server |
| Shows what changes during the day (stock, prices, opening hours), and it has to be right without JavaScript | A new build after each change, when a minute or two of delay is fine; else pages made for each request, which needs a host that runs the framework |

**Pages made for each request tie the framework to the host.** Astro has adapters for Cloudflare Workers, Netlify, Vercel and Node ([list](https://docs.astro.build/en/guides/on-demand-rendering/)). The one for Cloudflare no longer serves Cloudflare Pages ([since version 13](https://docs.astro.build/en/guides/integrations-guide/cloudflare/)). A static Astro site needs no adapter and runs on Pages too, with functions of its own beside it in a `functions/` folder ([how](https://developers.cloudflare.com/pages/functions/get-started/)).
So for a domain that stays and pages made for each request, take Astro on Netlify, on Vercel or on your own server, or a small server library on Cloudflare Pages, after looking up that it still runs there without an adapter.

## 3. The hosts

| Host | Free | A domain that is managed elsewhere | Watch out |
|---|---|---|---|
| **Cloudflare Workers**, static assets | Requests for static files free and unlimited, storage too ([billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)); 20,000 files of up to 25 MiB; headers in a `_headers` file, up to 100 rules ([limits](https://developers.cloudflare.com/workers/platform/limits/)) | No. It needs "an active Cloudflare zone" ([own domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)); keeping the settings elsewhere needs the Business or Enterprise plan ([partial setup](https://developers.cloudflare.com/dns/zone-setups/partial-setup/)) | Its free `workers.dev` address is not meant for production ([advice](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)) |
| **Cloudflare Pages** | 500 builds a month, the same file limits ([limits](https://developers.cloudflare.com/pages/platform/limits/)) | `www` or another subdomain with a CNAME; the bare address needs the move ([own domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)) | The older product. No end is announced, but Cloudflare sends new sites to Workers ([start page](https://developers.cloudflare.com/pages/)), and frameworks have begun to drop it. No timers, and logs only while you watch ([comparison](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)) |
| **Netlify** | 300 credits a month: 15 for a production deploy, 20 for each GB, 2 for each 10,000 requests. Forms are free ([credits](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/)) | Yes, `www` with a CNAME and the bare address with an ALIAS or A entry. It advises `www` as the main address ([external DNS](https://docs.netlify.com/manage/domains/configure-domains/configure-external-dns/)) | A hard limit: at zero, all sites of the account show "Site not available" until the next month. Ten deploys leave room for 7.5 GB |
| **Vercel** Hobby | 100 GB of transfer and 1 million requests a month ([plan](https://vercel.com/docs/plans/hobby)) | Yes, `www` with a CNAME and the bare address with an A entry ([domains](https://vercel.com/docs/domains/working-with-domains/add-a-domain)) | For "personal or non-commercial use" only ([terms](https://vercel.com/legal/terms)). A business needs the paid plan |
| **GitHub Pages** | 1 GB, a soft limit of 100 GB a month ([limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)) | Yes, `www` with a CNAME and the bare address with ALIAS or A entries ([domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)) | Files only. Not meant for running a business. On the free plan the repository must be public. We found no way to set response headers |
| **Your own server** | Nothing extra when the product already has one: a container with a small web server | Yes, with A and AAAA entries | You look after certificates, caching and uptime. The front door goes down together with the product |
| **The web space the owner has** | Paid already | It is there already | Ask what it can do: uploads over SFTP, own headers, a second folder for previews. Often files only, or PHP |

## 4. Deciding

Write the decision into `decisions.json` with the case it rests on ("the domain stays, because the email hangs on it") and what would change it. An account, a domain, an entry at the provider and a paid plan are the owner's to decide and create: put each in `research/delivery/owner-actions.md`, with the exact entry to add and what it does, in their words.

Build and test everything locally first; the page does not wait for any of them. The domain decides the canonical address, the sender of emails and the links in every card picture, so ask for it early. Keep headers and redirects in one file, and anything that only one host offers in one place, so that a move stays small.
