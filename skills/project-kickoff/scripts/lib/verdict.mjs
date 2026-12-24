// What a check of the doctor returns: `{ status: 'ok' | 'warn' | 'fail' | 'skip', summary, items: [string], fix }`.
export const ok = (summary) => ({ status: 'ok', summary, items: [] });
export const skip = (summary) => ({ status: 'skip', summary, items: [] });
export const verdict = (items, { good, bad, fix, status = 'fail' }) =>
  items.length === 0 ? ok(good) : { status, summary: bad, items, fix };
