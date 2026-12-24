// Simple patterns for values that look like secrets. A first net only: CI runs a real scanner.
import { lineAt } from './files.mjs';

const PATTERNS = [
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s+[A-Za-z0-9+/]{20}/g],
  ['an AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})/g],
  ['an Anthropic or OpenAI key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/g],
  ['a Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}/g],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/g],
  ['a Google API key', /\bAIza[A-Za-z0-9_-]{35}\b/g],
  ['a Grafana token', /\bgl(?:sa|c)_[A-Za-z0-9+/=_]{30,}/g],
  ['an npm token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['a password inside a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`<>${}]+:([^\s:/@"'`<>${}]{8,})@[^\s"'`]+/g],
];

/** Values that say themselves that they are only for the local machine or an example. */
const HARMLESS = /change[-_]?me|example|placeholder|password|secret|local|dev|test|dummy|your|xxx|^\*+$/i;

/** In an example file for the environment, a key that names a secret should have no real value. */
const ENV_LINE =
  /^\s*([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|API_?KEY|ACCESS_KEY)[A-Z0-9_]*)[ \t]*=[ \t]*["']?([^\s"'#]{12,})/gm;

/** Returns `[{ file, line, what }]`; the value itself is never repeated in the output. */
export function findSecrets(file, text) {
  const found = [];
  for (const [what, pattern] of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      if (match[1] !== undefined && HARMLESS.test(match[1])) continue;
      found.push({ file, line: lineAt(text, match.index), what: `looks like ${what}` });
    }
  }
  if (/(^|\/)\.env[^/]*$/.test(file)) {
    for (const match of text.matchAll(ENV_LINE)) {
      if (!HARMLESS.test(match[2]) && !match[2].startsWith('$')) {
        found.push({ file, line: lineAt(text, match.index), what: `${match[1]} has a value that looks real` });
      }
    }
  }
  return found;
}
