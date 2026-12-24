# Runbooks

What to do when something is wrong, written for a person who is tired and did not build it. Every alert links to its runbook (`runbook_url`), and an alert without one is not
finished. A runbook is written by the slice that adds the alert or the operation, while the knowledge is fresh, and corrected each time somebody uses it.

- Copy [`template.md`](template.md). One file for each service or operation; its alerts are sections in it.
- Commands are complete and were really run. Mark the ones that destroy something.
- No secrets, no names of customers. Say where a secret is, not what it is.
- During an incident copy [`incident-template.md`](incident-template.md) to `docs/incidents/<date>-<short-name>.md` and fill it in as you go.

| Runbook | For |
|---|---|
