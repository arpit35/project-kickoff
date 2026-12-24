# The stack of the landing site

Looked up 2026-12-24. Look the versions up again when the site is built (`npm view <package> version`), pin what you take, and record the choice in `docs/adr/`.

## The choice

| | Astro 7.5 | Next.js 16.5, static export | Vite 8.4, plain or with React |
|---|---|---|---|
| What it is | A generator for content sites | The app framework, writing files instead of running a server | A build tool; pages and rendering are yours |
| JavaScript a visitor gets | None, until a component asks for it | The React runtime on every page | With React: all of it, and an empty page without it. Plain: only what you write |
| React components from 21st.dev | Yes, rendered to HTML at build time | Yes | Yes, in the browser |
| Pictures | Resized and converted at build time | The default optimiser does not work in an export; needs a loader of your own | A plugin or by hand |
| Fonts | Downloaded at build time, served from the site | Self-hosted by `next/font` | By hand |
| Security headers, redirects | From the host; a content policy with hashes is built in | `headers`, `redirects` and `rewrites` do not work in an export | From the host |
| Markdown pages (docs, changelog, legal) | Built in, with checked front matter | With added packages | With added packages |
| Licence, Node | MIT, Node ≥ 22.23.4 | MIT, Node ≥ 20.9 | MIT, Node ≥ 20.19 or ≥ 22.12 |

**Default: Astro, static output.** It needs no adapter and runs on every host in [hosting.md](hosting.md). A landing page is mostly words and pictures, and Astro sends exactly those. It takes React components as they are, so what 21st.dev offers fits in and costs the visitor nothing until it has to react to something.

**Take another one when:**

- the whole site is one page with no pages beside it: plain Vite and HTML, or a single HTML file;
- the product itself is a Next.js app and its owner wants one framework: a second Next.js project in `site/` with `output: 'export'`, accepting the JavaScript;
- documentation is the main thing: Starlight, which is Astro with a documentation theme;
- what the page shows changes during the day and has to be right without JavaScript: pages made for each request. Then the host decides with you. Astro does it with an adapter for Cloudflare Workers, Netlify, Vercel or Node, no longer for Cloudflare Pages. Where only that one fits, because the domain stays with another provider, take a small server library that needs no adapter, or another host ([hosting.md](hosting.md), section 2).

Worth knowing: the company behind Astro joined Cloudflare in January 2026. The project stays open source under MIT ([announcement](https://astro.build/blog/joining-cloudflare/)), and a static build runs on any host. Its adapter for Cloudflare serves Workers only.

Sources: [astro](https://registry.npmjs.org/astro/latest), [next](https://registry.npmjs.org/next/latest), [vite](https://registry.npmjs.org/vite/latest), [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports), [Astro islands](https://docs.astro.build/en/concepts/islands/).

## What goes in

| Part | Default | Why |
|---|---|---|
| Language | TypeScript, strict, with `astro check` | Same bar as the app |
| Styles | Tailwind CSS 4 (4.3.5, MIT) on the project's tokens as CSS variables | References from 21st.dev are written in it. A plain-CSS app can keep plain CSS |
| Components | `.astro` files; React only where state is needed | No runtime for a heading |
| Content | Content collections in Markdown for docs front, changelog and legal pages | The build fails on missing front matter |
| Icons | The app's set, as inline SVG | One look, no icon font |
| Motion | CSS transitions, keyframes and scroll-driven animations behind `@supports`; a small `IntersectionObserver` for the rest | Free for the visitor |
| Tests | Playwright with axe (a project for each browser and size, as in the app), Lighthouse CI, `node:test` or Vitest for logic | The same tools as the app, installed separately |
| Package manager | The same as the app's, with a lockfile in `site/` | |

**Each library is named for the owner's yes, with its pinned version and licence.** The design skill's recipes reach for some of them:

- `motion` 15 (MIT): only inside an island that needs spring or layout animation.
- `gsap` 3.15 is free of charge but under its own licence, not an open-source one: read <https://gsap.com/standard-license> before saying yes.
- `three` for real 3D: heavy, loaded only when it is visible, with a still picture as the fallback. The recipes load an old version from a CDN; install the current package instead.
- `hls.js` only for long video. A short loop needs an MP4 and a poster.

## Islands

A component without a directive becomes HTML and ships no JavaScript. Add one only to what reacts:

| Directive | For |
|---|---|
| none | Text, cards, tables, almost everything |
| `client:visible` | A demonstration or calculator further down the page |
| `client:idle` | A small thing on the first screen that may wait |
| `client:media` | Something that exists on one size only |
| `client:load` | Rarely right on a landing page |
| `client:only` | Avoid: the visitor sees nothing without JavaScript |

A menu, an accordion or a dialog needs no island: `<details>`, `popover` and `<dialog>` do it in HTML.

## Pictures and video

- Import pictures through Astro's `<Picture>` or `<Image>`, in AVIF or WebP, with `widths` and `sizes`. Width and height are always set, so that nothing jumps.
- The main picture of the first screen: `loading="eager"`, `fetchpriority="high"`. All others lazy.
- Screenshots stay sharp as lossless WebP or high-quality AVIF. Check small text at real size.
- Card pictures (1200 × 630) are PNG or JPEG, because some readers of cards do not take AVIF.
- Video: H.264 MP4 without sound, 1080p at most and a smaller one for phones, `muted playsinline preload="none"`, a poster, and a button to pause it when it loops.

## Fonts

Serve them from the site: no request to a font service, because it would give each visitor's address to a third party and cost a connection. Astro's `fonts` setting downloads them at build time:

```js
// astro.config.mjs
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://example.com', // the canonical address; sitemap and cards need it
  fonts: [{ provider: fontProviders.fontsource(), name: 'Inter', cssVariable: '--font-body' }],
  security: { csp: true },
});
```

Use the app's own font files when it has them. Two families at most, only the weights in use, preload only the one in the headline. Check that the licence allows web use, and keep its text beside the files.

## Headers

`security.csp` writes a content policy with a hash for each script and style into every page as a `<meta>` element. What a meta element cannot do comes from the host. On hosts that read a `_headers` file, `site/public/_headers`:

```
/*
  Content-Security-Policy: frame-ancestors 'none'
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

On your own server the same lines go into the web server's settings. Test the headers on the deployed address, not only in the file.

What trips people up:

- The policy is not active in `astro dev`. Test with `astro build` and `astro preview`.
- An inline `style="…"` attribute is not covered by the hashes and gets blocked. Use classes. References from 21st.dev often carry inline styles.
- `<ClientRouter />` and Shiki highlighting do not work with the policy. A landing page needs neither.
- Since Astro 7 white space is treated as in JSX: a line break between two inline elements no longer leaves a space. Write `{" "}` where words would run together.
- Any counter, form challenge or video host has to be allowed by name in the policy. That is the point: each one is a decision.

## Folders

```
site/
  CLAUDE.md  README.md  package.json  <lockfile>  astro.config.mjs  tsconfig.json
  .claude/skills/motionsites-web-builder/     the design skill, only here
  public/                                     favicon, robots.txt, _headers, card pictures
  scripts/                                    check-boundaries.mjs, sync-tokens.mjs, take-screenshots
  src/
    pages/       one file for each address
    sections/    Hero, HowItWorks, …: one job each
    components/  small shared parts
    content/     Markdown: docs front, changelog, legal
    assets/      product screenshots, by release
    styles/      tokens.css (generated), global.css
  tests/         unit and browser tests
```

## Continuous integration and deploy

The module brings the site's steps for `verify` and for CI. They call the scripts `check`, `build`, `test` and `test:e2e` of `site/package.json`: `check` holds types, lint, format, boundaries and tokens; `test:e2e` runs on the built files and holds Lighthouse. They run when `site/` changes; add the app's token file and the exported plan data to what triggers them. The deploy is a workflow of its own: it uploads the tested folder, does not build again, and starts only after the owner's yes to publish. A preview carries `noindex`. The way back is to upload the previous build.
