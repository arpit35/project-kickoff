---
name: one-design-skill-per-part
description: "The app and the landing page each have their own design skill; the two are never mixed, and each UI brief names one"
metadata:
  type: feedback
---

The app and the landing page are each designed with the one skill that `uiSkills` in
`research/delivery/delivery.config.json` names for them. Neither part uses the other's skill. The owner approves a
visual direction on pictures before screens are built on it.

**Why:** with two design skills side by side, agents pick the wrong one, and finished screens have to be made again.

**How to apply:** the landing page's skill is installed only inside its own folder. A slice that touches both parts is
split. If a skill is replaced, change the rule in every `CLAUDE.md`, agent definition and brief template on the same
day.
