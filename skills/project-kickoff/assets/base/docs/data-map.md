# Data map

Every field that holds personal data: why it is kept, where, for how long, and how it is deleted. A slice that stores, sends or logs personal data adds or
changes its rows in the same change; the definition of done checks it. When the law or a customer asks "what do you know about me", this page is the answer.

Personal data is anything that identifies a person, directly or not: name, email address, account ID, IP address, device, location, payment details, and free text that a
person typed about themselves or somebody else.

## Commitments

Decide these before the first personal data is stored, and write each one down here with its number once a test or a control keeps it:

- **Deletion**: how many days after a person deletes their account their data is gone or anonymous, and how long backups still hold it
- **Export**: that a person can get everything about them, and how
- **Telemetry**: that logs, metrics and traces carry none of it, except where a row below says so

## Inventory

| Data | Store | Purpose | Legal basis | Kept for | Deleted by | Guard |
| ---- | ----- | ------- | ----------- | -------- | ---------- | ----- |

- **Legal basis**: contract, consent, legal duty, or legitimate interest with the reason (GDPR Art. 6, or the law that applies).
- **Deleted by**: the job, the cascade or the setting that removes it.
- **Guard**: the test or the control that keeps the row true, for example a redaction test.

## Processors

| Company | Receives | Purpose | Region | Agreement |
| ------- | -------- | ------- | ------ | --------- |
