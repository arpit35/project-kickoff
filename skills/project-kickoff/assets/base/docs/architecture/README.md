# Architecture

How the parts fit together today. The reasons are in the [decision records](../adr/README.md); this folder describes the result, so it changes with the code.

One file for each topic that crosses parts of the product and that a new developer or agent cannot read off the code in a few minutes, written by the slice that builds
the thing. For example, when the product has them:

- `overview.md`: the parts, what each one owns, and who calls whom, as one diagram with a short text
- `telemetry.md`: names, attributes, allowed metric labels, what is never recorded
- `security.md`: who can sign in, roles, where secrets live, what the threats are. What answers each one, with its test, is a row of the register in `docs/security/`
- `data.md`: the main records, who owns them, how a change of the schema is made

Keep a file to a page or two, begin with what it is for, and delete it when it stops being true. Diagrams are text (Mermaid), so that a change shows in a diff.

| File | What it explains |
| ---- | ---------------- |
