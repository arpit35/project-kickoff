// What the doctor judges a project by. Before its first gate a project has only what the research needs, and
// one that ended at that gate never gets more: nothing else is missing there.
import { readLedger } from '../../assets/base/research/plan/lib/ledger.mjs';
import { RESEARCH, RESEARCH_FILES } from './stages.mjs';

const NOT_NEEDED = /\bnot needed, ended at the gate\b/i;
const HAS_ENDED = ['done', 'dropped'];

function rowsOf(text) {
  try {
    return readLedger(text ?? '').filter((row) => !row.building);
  } catch {
    return []; // the check of the ledger says what is wrong with it
  }
}

/**
 * The gate at which the owner ended the project: `{ gate, open }`, with the rows that nobody closed, or
 * null. The last gate counts, so an idea that was opened again, with a new gate below, has not ended.
 */
export function endedAt(rows) {
  const at = rows.findLastIndex((row) => row.id === 'GATE' && !NOT_NEEDED.test(row.output));
  const gate = rows[at];
  if (gate?.status !== 'done') return null;
  const later = rows.slice(at + 1);
  const isClosed = later.length > 0 && later.every((row) => row.status === 'done' && NOT_NEEDED.test(row.output));
  if (!/^Ended:/i.test(gate.output) && !isClosed) return null;
  return { gate, open: rows.filter((row) => !HAS_ENDED.includes(row.status)) };
}

/** `{ isResearch, isResearched, isDecided, ended }` from the stage of the scaffold and the text of the ledger. */
export function scopeOf(stage, ledger) {
  const rows = rowsOf(ledger);
  const ended = endedAt(rows);
  return {
    ended,
    /** Only the research is judged. */
    isResearch: stage === RESEARCH || ended !== null,
    /** A new round of research has rows of its own, and K3 stays done meanwhile. */
    isResearched:
      rows.some((row) => row.id === 'K3' && row.status === 'done') &&
      !rows.some((row) => /^[RG]\d/.test(row.id) && !HAS_ENDED.includes(row.status)),
    /** The owner has answered at every gate there is. */
    isDecided: rows.some((row) => row.id === 'GATE') && rows.every((row) => row.id !== 'GATE' || row.status === 'done'),
  };
}

/** Whether a file belongs to the research. */
export const isOfResearch = (file) =>
  RESEARCH_FILES.includes(file) || /^research\/(research_notes|reports)\//.test(file);

/** The last sentence about a project in which nothing is left to fix. */
export function nextOf({ ended, isResearch, isResearched, isDecided }) {
  if (ended) return 'In order. The project ended at its gate, and everything that belongs to it is there.';
  if (!isResearch) return null;
  if (isDecided) return 'In order. The owner goes on: run scaffold.mjs without --stage, then this check again.';
  if (isResearched) return 'In order. The research is complete, and the owner now chooses whether and how to go on.';
  return 'In order so far. The project is at the research stage.';
}
