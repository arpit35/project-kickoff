// sample-project.mjs <folder>: sets up a made-up project with every module there is, for this repository's own checks.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const skill = resolve(import.meta.dirname, '../../skills/project-kickoff')
if (!process.argv[2]) throw new Error('Name the folder for the project.')
const target = resolve(process.argv[2])

const answers = {
  projectName: 'Tidepool',
  projectSlug: 'tidepool',
  tagline: 'Habits for a small group',
  defaultBranch: 'main',
  maxAgents: 3,
  modules: readdirSync(join(skill, 'assets/modules')),
  parts: ['screens', 'server', 'remote'],
  form: 'whole',
  nodeVersion: '26',
  pythonVersion: '3.14',
  githubOwner: 'tidepool-app',
}

mkdirSync(join(target, 'research'), { recursive: true })
writeFileSync(join(target, 'research/kickoff.json'), JSON.stringify(answers, null, 2) + '\n')
execFileSync(process.execPath, [join(skill, 'scripts/scaffold.mjs'), '--target', target], { stdio: 'inherit' })
