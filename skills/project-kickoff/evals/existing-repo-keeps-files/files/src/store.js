import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';

const db = new DatabaseSync(process.env.LINKS_DB ?? 'links.db');
db.exec('CREATE TABLE IF NOT EXISTS links (code TEXT PRIMARY KEY, url TEXT NOT NULL)');

export function addLink(url) {
  const code = randomBytes(4).toString('hex').slice(0, 5);
  db.prepare('INSERT INTO links (code, url) VALUES (?, ?)').run(code, new URL(url).href);
  return code;
}

export function findLink(code) {
  return db.prepare('SELECT url FROM links WHERE code = ?').get(code)?.url ?? null;
}
