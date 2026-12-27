// What a template writes: its text for the parts of the product and the form of the set-up, with the answers in it.
import { readFileSync } from 'node:fs';
import { UsageError } from './cli.mjs';
import { joinRules } from './gitignore.mjs';
import { PARTS, asksForParts, onlyFor } from './parts.mjs';
import { holdingOf } from './pieces.mjs';
import { hashOf } from './placing.mjs';
import { RESEARCH, splitAt } from './stages.mjs';
import { PLACEHOLDERS, placeholderPattern } from './templates.mjs';

/** As long as nobody has said what the product consists of, it may have everything. */
export const partsOrAll = ({ parts = PARTS }) => parts;

/**
 * What a template writes in this stage. `onUnknown` hears of a placeholder that is not on the list, `onMissing` of an
 * answer there is none for.
 */
function contentOf(template, answers, stage, { onUnknown = () => {}, onMissing = () => {} } = {}) {
  const fill = ({ source, from, to, isTemplate }) => {
    const content = source ? readFileSync(source) : Buffer.alloc(0);
    if (!isTemplate) return content;
    const whole = content.toString('utf8');
    if (!answers.parts && asksForParts(whole)) onMissing('parts', to);
    const text = onlyFor(whole, [...partsOrAll(answers), answers.form], from, holdingOf(answers)).replace(
      placeholderPattern(),
      (all, name) => {
        const key = Object.hasOwn(PLACEHOLDERS, name) ? PLACEHOLDERS[name] : null;
        if (!key) onUnknown(`template ${from} uses ${all}, which is not a known placeholder`);
        else if (answers[key] === undefined) onMissing(key, to);
        const value = String(answers[key] ?? all);
        return to.endsWith('.json') ? JSON.stringify(value).slice(1, -1) : value;
      },
    );
    return Buffer.from(text, 'utf8');
  };
  if (template.more)
    return Buffer.from(joinRules([template, ...template.more].map((part) => fill(part).toString('utf8'))));
  const content = fill(template);
  if (stage !== RESEARCH || !template.growsAt) return content;
  return Buffer.from(splitAt(content.toString('utf8'), template.growsAt).start);
}

/**
 * The templates with their content: `{ items, lacking }`. Refuses with every problem at once. A dry run goes on
 * without the answers that are missing and names them in `lacking`, because the size is asked before the stack is.
 */
export function render(templates, answers, { missing, stage, dryRun }) {
  const problems = [];
  const needs = new Map();
  const listeners = {
    onUnknown: (problem) => problems.push(problem),
    onMissing: (key, to) => needs.set(key, [...(needs.get(key) ?? []), to]),
  };
  const items = templates.map((item) => ({ ...item, content: contentOf(item, answers, stage, listeners) }));
  const lacking = [];
  for (const [key, users] of needs) {
    const files = [...new Set(users)];
    const ask = missing.get(key) ?? 'it has no default';
    if (dryRun) lacking.push(`"${key}": ${ask}`);
    else
      problems.push(
        `answer "${key}" is missing: ${ask} (needed by ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ''})`,
      );
  }
  if (problems.length > 0) throw new UsageError([...new Set(problems)]);
  return { items, lacking };
}

/** Whether the template is still the one that was offered last, so that only an answer in it is another one. A part
 *  or a piece that came or went, or the other form, is more than that: its text has to reach a file the project has
 *  changed, too. */
export function isOnlyAnswers(item, record, stage, { parts, form, pieces, modules }) {
  const recorded = record.files[item.to];
  if (!item.isTemplate || !recorded || hashOf(item.content) === recorded) return false;
  return hashOf(contentOf(item, { ...record.answers, parts, form, pieces, modules }, stage)) === recorded;
}
