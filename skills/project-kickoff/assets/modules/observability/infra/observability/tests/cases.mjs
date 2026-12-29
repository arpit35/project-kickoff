// What the collector has to mask, and what it has to leave alone. redaction.test.mjs runs this list through the lines of
// the Alloy files, without a container; probe.mjs sends it through the running collector and looks for it in the stores.
//
// A new kind of secret in the product gets a line in MASKED. A text that was masked although nobody needed that gets one in
// KEPT. The made-up secrets are put together while this runs: written out, the secret scanner would stop the repository's
// own CI.
//
// A filter that the code has as well, in the browser or in a service, is held to the same list, or the three drift apart.
// `node infra/observability/tests/cases.mjs` prints it as JSON for a test in another language.
import { pathToFileURL } from 'node:url'

const join = (...parts) => parts.join('')

const WORD = join('hunter', '2-Xk9')
const PHRASE = 'correct horse battery'
const TOKEN = join('opaque', 'Acc3ssT0ken', 'Value')
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ1c2VyLTEifQ', 'c2lnbmF0dXJlLXZhbHVl'].join('.')
const EMAIL = join('ada.lovelace', '@', 'example.com')
const HEX = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'

/** What a secret in an address is called, and how the signs around it are written once that address stands in another text. */
const NAMES = [
  ...['access_token', 'id_token', 'refresh_token', 'token', 'code', 'client_secret', 'secret', 'password'],
  ...['api_key', 'apikey', 'key', 'signature', 'sig', 'AWSAccessKeyId', 'X-Amz-Signature', 'X-Amz-Credential'],
  ...['X-Amz-Security-Token', 'X-Goog-Signature', 'X-Goog-Credential'],
]
const BEFORE = [
  '?',
  '&',
  ';',
  '#',
  '&amp;',
  '\\u0026',
  '\\\\u0026',
  '%3F',
  '%3f',
  '%26',
  '%23',
  '%253F',
  '%2526',
  '%25253F',
]
const EQUALS = ['=', '%3D', '%3d', '%253D', '\\u003d']
const inAddress = (name, before, equals) => `GET /back${before}${name}${equals}${TOKEN} took 12 ms`
/** Every name with every way to write the signs around it: `[the text, its secret]`. */
export const ADDRESSES = NAMES.flatMap((name) =>
  BEFORE.flatMap((before) => EQUALS.map((equals) => [inAddress(name, before, equals), TOKEN])),
)

/** `[what it is, the text, what may never come out of it]` */
export const MASKED = [
  ['a password in a sentence', `sign-in failed with password=${WORD} for the user`, WORD],
  ['a password after a colon', `password: ${WORD}`, WORD],
  ['a password with a comma in it', `password=${WORD},x7 was refused`, `${WORD},x7`],
  ['a password in JSON', `{"user":7,"password":"${WORD}"}`, WORD],
  ['a password with blanks in JSON', `{"password": "${PHRASE}", "user": 7}`, 'horse battery'],
  ['a password with an apostrophe in JSON', `{"password":"it's ${WORD}","user":7}`, WORD],
  ['a password in JSON inside JSON', String.raw`{"body":"{\"password\":\"${PHRASE}\",\"user\":7}"}`, 'horse battery'],
  ['a password as Python prints it', `{'password': '${PHRASE}', 'user': 7}`, 'horse battery'],
  ['a password in a name of its own', `loginPassword=${WORD}`, WORD],
  ['the hash of a password', `password_hash=${HEX}`, HEX],
  ['a token after a colon', `token: ${TOKEN}`, TOKEN],
  ['a secret in the environment', `CLIENT_SECRET=${TOKEN} APP_SECRET_KEY='${WORD}'`, [TOKEN, WORD]],
  ['a key of a cloud', `aws_secret_access_key = ${TOKEN}`, TOKEN],
  ['a key in a header', `x-api-key: ${TOKEN}`, TOKEN],
  ['a header with a bearer', `Authorization: Bearer ${TOKEN}`, TOKEN],
  ['a header with a scheme of its own', `Authorization: Token ${HEX}`, HEX],
  ['a header in JSON', `{"headers":{"authorization":"Token ${HEX}","accept":"*/*"}}`, HEX],
  ['every cookie of a header', `Cookie: theme=dark; sid=${TOKEN}`, TOKEN],
  ['a bearer in a sentence', `the call with Bearer ${TOKEN} was refused`, TOKEN],
  ['a bearer without a capital letter', `bearer ${HEX}`, HEX],
  [
    'basic credentials',
    `basic ${Buffer.from(`ada:${WORD}`).toString('base64')}`,
    Buffer.from(`ada:${WORD}`).toString('base64'),
  ],
  ['the password in an address', `cannot reach postgresql://app:${WORD}@postgres:5432/app`, WORD],
  ['a password with @ in an address', `redis://:p@ss${WORD}@valkey:6379/0`, `ss${WORD}`],
  ['a token as the user of an address', `https://${TOKEN}@example.com/repository.git`, TOKEN],
  ['a signed address', `https://files.example.com/a.bin?X-Amz-Expires=900&X-Amz-Signature=${HEX}`, HEX],
  ['a code in an address', `GET /auth/callback?state=1&code=${TOKEN}`, TOKEN],
  ['a code in an address inside an address', `/sign-in?next=%2Fcallback%3Fcode%3D${TOKEN}`, TOKEN],
  [
    'a code in an address that JSON has escaped',
    String.raw`{"url":"/auth/callback?state=1\u0026code=${TOKEN}"}`,
    TOKEN,
  ],
  // Each name, each sign before it and each one after it, for the running collector. The tests take all of ADDRESSES.
  ...NAMES.map((name, n) => [
    `${name} in an address`,
    inAddress(name, BEFORE[n % BEFORE.length], EQUALS[n % EQUALS.length]),
    TOKEN,
  ]),
  ['a password whose sign JSON has escaped', String.raw`{"line":"password\u003d${WORD}","n":7}`, WORD],
  ['a signed token', `the token ${JWT} has expired`, JWT],
  ['an email address', `no account for ${EMAIL}`, EMAIL],
  ['an email address in the query of an address', `/search?q=${EMAIL.replace('@', '%40')}`, 'lovelace'],
  [
    'an email address in an address inside an address',
    `/sign-in?next=%2Finvite%3Fto%3D${EMAIL.replace('@', '%2540')}`,
    'lovelace',
  ],
  ['a key with a known beginning', `used ${join('ghp', '_', HEX.slice(0, 36))} there`, HEX.slice(0, 36)],
  ['a private key', join('-----BEGIN ', 'PRIVATE KEY-----\n', HEX, '\n-----END ', 'PRIVATE KEY-----'), HEX],
]

/** Ordinary texts: a mask that eats them hides the reason of a fault. */
export const KEPT = [
  'GET /orders/{id} answered 500 in 0.312 s',
  'connection refused: postgres:5432 (10.0.0.7), attempt 3 of 5',
  'upstream answered 503 from http://api:8000/readyz',
  'max_tokens=4096, output_tokens: 512, token count: 9',
  'status_code=500 error code: 1205, code=E42',
  'cache key=orders:42:page:1, sort key: created_at, primary key (id)',
  // Put together here, because the secret scan takes the whole line for a key.
  `Idempotency-Key: ${['5f0c1f7e', '2b7a', '4c55', '9a53', '0f3f6f0f9d11'].join('-')}`,
  'trace_id=4bf92f3577b34da6a3ce929d0e0e4736 session_id=ab12',
  'password reset mail queued; the token expired; a cookie banner was closed',
  'basic authentication failed, see the basic settings',
  "Unexpected token '<', the answer is not valid JSON",
  'image postgres:18.6@sha256:e3d24f6906d0760bf4da0dae872415391ededefad23fd471c47dc53b0ddf3c42',
  '{"route":"/orders","took":12,"password":"","user":7}',
  'File "/app/orders/service.py", line 42, in create',
  String.raw`/files?page=2&sort=name\u0026dir=asc%26size%3D10%2526view%253Dlist`,
  'GET /packages/react%4019.2.0 and 5%40 of them',
  String.raw`a share of 100%25, R\u0026D, and 50%26 more`,
]

/** Fields that go because of their name, whatever is in them. */
export const DELETED = [
  'password',
  'userPassword',
  'db.password',
  'access_token',
  'csrfToken',
  'client_secret',
  'authorization',
  'http.request.header.authorization',
  'cookie',
  'http.request.header.set-cookie',
  'x-api-key',
  'apiKey',
  'aws.secret_access_key',
  'smtp.credentials',
  'email',
  'user.email',
  'customerEmail',
  'client.address',
  'client.port',
  'network.peer.address',
  'net.sock.peer.addr',
  'http.client_ip',
  'enduser.id',
  'user.full_name',
  'url.query',
]

/** Fields that stay, with their value. */
export const FIELDS_KEPT = {
  'http.route': '/orders/{id}',
  'http.response.status_code': 500,
  'server.address': 'postgres',
  'server.port': 5432,
  'user.hash': 'a1b2c3',
  'exception.type': 'ValueError',
  'db.system.name': 'postgresql',
  'messaging.destination.name': 'mail',
  'gen_ai.usage.output_tokens': 512,
  'code.function.name': 'create',
}

/**
 * Parts that a test of a filter in the code repeats to one long word. An expression that looks for the beginning of a
 * match at each letter takes four times as long for twice the text: 100,000 letters are enough to stop a server for a
 * minute. So 16 times the text may take at most 80 times as long, the best of several runs each (16 is in proportion, 256
 * the square). It is the growth that counts and not the time, which depends on the computer. The collector needs no such
 * test: the time of its expressions is in proportion to the text by the way they are built.
 */
export const REPEATED = [
  'a',
  'a.',
  'a-',
  'a@',
  'a%40',
  'eyJaa-',
  'eyJaa.',
  '%',
  '%25',
  '?',
  '?a=',
  'token',
  'x://a:',
  '-----BEGIN ',
  '"',
  '\\',
  '\n',
]

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify({ masked: MASKED, addresses: ADDRESSES, kept: KEPT, repeated: REPEATED }))
