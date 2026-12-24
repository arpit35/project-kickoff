import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.LINKS_DB = ':memory:';
const { addLink, findLink } = await import('../src/store.js');

test('finds the address of a code again', () => {
  const code = addLink('https://example.com/a');
  assert.equal(findLink(code), 'https://example.com/a');
});

test('knows nothing about a code that was never given out', () => {
  assert.equal(findLink('nope'), null);
});
