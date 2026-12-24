---
name: any-cloud
description: "The product is tied to no cloud: standard services behind adapters, going online comes last, the owner picks the provider then"
metadata:
  type: project
---

Nothing the product needs may exist at only one provider. What it needs is reached through open protocols, the ones
named in `CLAUDE.md`. A provider's own library lives only in an adapter that another can replace by a setting.

**Why:** the owner wants to choose the provider late, by price and need, and to be able to leave it again.

**How to apply:** develop and test on the local stack. Every service has a stand-in there, and tests that need the real
one wait for the milestone in which the product goes online. Do not ask which cloud before then. Related:
[[keys-come-last]].
