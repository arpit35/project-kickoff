// Runs Playwright in the pinned Linux of playwright.Dockerfile, so that a picture is the same on every computer and in CI.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'

import { packageFolders, runArguments, versionProblem, workersFor } from './lib/playwright-image.ts'

const HELP = `
node scripts/playwright-docker.ts pictures [word …]            compares the pictures of every *.visual.spec.ts
node scripts/playwright-docker.ts pictures --update [word …]   makes those anew that changed. Look at each one of them
node scripts/playwright-docker.ts test [word …]                any other tests, for example test --project='webkit-*'

The words go to \`playwright test\`: a file, --project, -g. Needs Docker, and the packages installed here too.
PLAYWRIGHT_DOCKER_MEMORY_GB   what the container may take, else 6
E2E_BASE_URL                  tests that address; a server on this computer is host.docker.internal there

Exit: what Playwright says; 2 for wrong use, or when image and package are not the same version.`

const frontend = resolve(import.meta.dirname, '..')
const root = resolve(frontend, '..')
const read = (...path: string[]) => readFileSync(resolve(...path), 'utf8')

function stop(text: string): never {
  console.error(text)
  process.exit(2)
}

const [task, ...rest] = process.argv.slice(2)
if (task === '--help') {
  console.log(HELP)
  process.exit(0)
}
if (task !== 'pictures' && task !== 'test') stop(HELP)

const dockerfile = read(frontend, 'playwright.Dockerfile')
const installed: unknown = JSON.parse(read(frontend, 'node_modules/@playwright/test/package.json')).version
const problem = versionProblem(dockerfile, String(installed))
if (problem) stop(problem)

const memoryGb = Number(process.env.PLAYWRIGHT_DOCKER_MEMORY_GB ?? 6)
if (!(memoryGb > 0)) stop('PLAYWRIGHT_DOCKER_MEMORY_GB is a number of gigabytes')

const settings: { project: { slug: string } } = JSON.parse(read(root, 'research/delivery/delivery.config.json'))
const { slug } = settings.project
// A lane has a Compose name of its own, so two lanes do not take each other's container. Two runs in one folder do.
const name = `${process.env.COMPOSE_PROJECT_NAME ?? slug}-playwright`
const image = `${slug}-playwright`

const list = ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'package.json', '**/package.json']
const listed = spawnSync('git', list, { cwd: root, encoding: 'utf8' })
if (listed.status !== 0) stop('git does not list the files of this repository')
const folders = packageFolders(
  existsSync(resolve(root, 'pnpm-workspace.yaml')),
  listed.stdout.split('\n').filter(Boolean),
)

// The Dockerfile alone goes to Docker: nothing of the repository belongs into this image.
const asked = ['build', '--quiet', '--build-arg', `PACKAGE_FOLDERS=${folders.join(' ')}`, '--tag', image, '-']
const built = spawnSync('docker', asked, {
  input: dockerfile,
  stdio: ['pipe', 'ignore', 'inherit'],
})
if (built.error) stop(`Docker does not answer: ${built.error.message}`)
if (built.status !== 0) process.exit(built.status ?? 1)

const isPictures = task === 'pictures'
const isUpdate = isPictures && rest.includes('--update')
const words = rest.filter((word) => !(isPictures && word === '--update'))
const given = ['CI', 'GITHUB_ACTIONS', 'E2E_BASE_URL', 'PLAYWRIGHT_JUNIT_OUTPUT_FILE'].flatMap((key) => {
  const value = process.env[key]
  return value ? [[key, value]] : []
})
const env = {
  ...Object.fromEntries(given),
  ...(isPictures ? { E2E_PICTURES: '1' } : {}),
}
// Linux alone knows owners in a mounted folder; on Windows and macOS Docker gives the files to the person by itself.
const user = process.platform === 'linux' ? `${process.getuid?.()}:${process.getgid?.()}` : undefined
const run = runArguments({
  ...{ image, name, root, memoryGb, folders, env },
  ...(user && { user }),
  words: [
    'test',
    `--workers=${workersFor(memoryGb, availableParallelism())}`,
    ...(isPictures && !words.some((word) => word.startsWith('--project')) ? ['--project=*'] : []),
    // `changed`, never `all`: that one also rewrites pictures in which nobody sees a difference. Without --update a
    // missing picture is a failure, and not written in passing.
    ...(isPictures ? [`--update-snapshots=${isUpdate ? 'changed' : 'none'}`] : []),
    ...words,
  ],
})
const { status } = spawnSync('docker', run, { stdio: 'inherit' })
if (status === null) console.error(`Stopped. If the container goes on: docker rm --force ${name}`)
process.exit(status ?? 1)
