# Skills of the landing site

Installed here on purpose and nowhere else: not in the repository's `.claude/skills`, not in the personal skills folder, not as a plugin. A design skill that every session can see ends up steering the app too.

| Skill                     | Source                                           | Pinned commit                                | Reviewed                                 | Licence                                                         |
| ------------------------- | ------------------------------------------------ | -------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------- |
| `motionsites-web-builder` | <https://github.com/Motionsites-AI/claude-skill> | [[FILL: full commit id, or "not installed"]] | [[FILL: date and by whom, or "not yet"]] | MIT for `SKILL.md` and `references/`; the text is in its folder |

**Left out:** `examples/` and `media/` belong to MotionSites and may not be redistributed as a collection, so they are never put into this repository, private or not. `scripts/shoot.py` is replaced by the site's own browser run.

**Unchanged:** the copied files are exactly those of the pinned commit. What we do differently is in [site/CLAUDE.md](../../CLAUDE.md), which comes first.

**Updating:** clone the new commit into a temporary folder, read what changed since the pinned one before any session loads it, get the owner's yes, replace `SKILL.md`, `references/` and `LICENSE`, change the row above, and run `node site/scripts/check-boundaries.mjs --machine`.

**Adding another skill** needs the owner's yes, the same reading and a row here, and its own table under "Design tools" in [site/CLAUDE.md](../../CLAUDE.md). The app's skill never comes here; the check fails on it.
