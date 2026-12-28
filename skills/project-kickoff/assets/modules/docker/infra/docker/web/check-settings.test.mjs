import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FILE = join(HERE, '10-check-settings.envsh').replaceAll('\\', '/')

/** On Windows the shell that Git brings; a `sh` from the PATH could be another system's, which knows no C:/. */
function findShell() {
  if (process.platform !== 'win32') return 'sh'
  const { stdout } = spawnSync('git', ['--exec-path'], { encoding: 'utf8' })
  return [stdout && join(stdout.trim(), '../../../usr/bin/sh.exe')].find((path) => path && existsSync(path))
}
const shell = findShell()

/** The values that the image has when nobody sets any. */
const dockerfile = [join(HERE, '../web.Dockerfile'), join(HERE, '../web.Dockerfile.tmpl')].find(existsSync)
const DEFAULTS = Object.fromEntries(
  [...readFileSync(dockerfile, 'utf8').matchAll(/^\s+(WEB_\w+)=("?)(.*?)\2(?: \\)?$/gm)].map(([, name, , value]) => [
    name,
    value,
  ]),
)

/** Reads the file in as nginx's start script does, and says whether the script goes on. */
function start(values) {
  const env = { ...process.env, ...DEFAULTS, ...values }
  if (process.platform === 'win32') env.PATH = `${dirname(shell)}${delimiter}${process.env.PATH}`
  const { status, stdout, stderr } = spawnSync(shell, ['-c', 'set -e; . "$1"; echo goes on', 'sh', FILE], {
    env,
    encoding: 'utf8',
  })
  return { status, said: (stdout + stderr).trim() }
}

it('the log keeps the path of an address and nothing behind it, also when an app escaped the address once more', () => {
  const text = readFileSync(join(HERE, 'default.conf'), 'utf8')
  const [, pattern] = /"~[*](.*without_query.*)" [$]without_query;/.exec(text)
  const logged = (address) => new RegExp(pattern, 'i').exec(address).groups.without_query
  for (const sign of ['?', '%3F', '%3f', '%253F', '%23', '%2523'])
    assert.equal(logged(`/back${sign}code=x`), '/back', sign)
  for (const path of ['/', '/a%20b/50%25.txt']) assert.equal(logged(path), path)
})

describe('the settings of the web container', { skip: !shell && 'there is no POSIX shell here' }, () => {
  it('that the image brings are good', () => {
    assert.equal(Object.keys(DEFAULTS).length, 7)
    assert.deepEqual(start({}), { status: 0, said: 'goes on' })
  })

  for (const [what, values] of [
    [
      'of the local stack',
      {
        WEB_ENVIRONMENT: 'local',
        WEB_SIGN_IN_URL: 'http://localhost:8180/realms/app',
        WEB_CSP_CONNECT_SRC: "'self' http://localhost:8180 http://localhost:8333 ",
        WEB_HSTS: '',
      },
    ],
    [
      'of a server',
      {
        WEB_API_URL: 'https://api.example.com/v1',
        WEB_SIGN_IN_URL: 'https://id.example.com:8443/realms/app',
        WEB_TELEMETRY_URL: 'https://telemetry.example.com/collect/abc123',
        WEB_CSP_CONNECT_SRC: "'self' https://api.example.com https://*.files.example.com wss://live.example.com/feed",
        WEB_HSTS: 'max-age=63072000; includeSubDomains; preload',
      },
    ],
  ]) {
    it(`${what} are good`, () => assert.deepEqual(start(values), { status: 0, said: 'goes on' }))
  }

  for (const [what, name, value] of [
    ['a name with a quote in it', 'WEB_ENVIRONMENT', 'production"'],
    ['no name', 'WEB_ENVIRONMENT', ''],
    ['no address of the API', 'WEB_API_URL', ''],
    ['an address that leaves the site without a word', 'WEB_API_URL', '//elsewhere.example/api'],
    ['sign-in without https', 'WEB_SIGN_IN_URL', 'http://id.example.com/realms/app'],
    ['a server that only starts like localhost', 'WEB_SIGN_IN_URL', 'http://localhost.example.com/realms/app'],
    ['sign-in without a scheme', 'WEB_SIGN_IN_URL', 'id.example.com/realms/app'],
    ['a client id with a blank', 'WEB_SIGN_IN_CLIENT_ID', 'web app'],
    ['a script instead of an address', 'WEB_TELEMETRY_URL', 'javascript:alert(1)'],
    ['a quote that ends the JSON', 'WEB_TELEMETRY_URL', 'https://t.example.com/","x":"'],
    ['a second directive in the policy', 'WEB_CSP_CONNECT_SRC', "'self'; script-src *"],
    ['a second header', 'WEB_CSP_CONNECT_SRC', '\'self\'" always; add_header X-Other "1'],
    ['every server at once', 'WEB_CSP_CONNECT_SRC', '*'],
    ['every server with https', 'WEB_CSP_CONNECT_SRC', "'self' https:"],
    ['a policy that is empty', 'WEB_CSP_CONNECT_SRC', ''],
    ['a second line behind a good first one', 'WEB_CSP_CONNECT_SRC', "'self'\nhttp://elsewhere.example"],
    ['a time without its name', 'WEB_HSTS', '31536000'],
  ]) {
    it(`stop the start: ${what}`, () => {
      const { status, said } = start({ [name]: value })
      assert.equal(status, 1, said)
      assert.match(said, new RegExp(`^check-settings: ${name} (has to be|has a line break)[^\n]*$`))
    })
  }
})
