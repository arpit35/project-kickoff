import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { describe, it } from 'node:test'

import {
  checkImage,
  defaultFiles,
  isComposeFile,
  isDockerfile,
  isWorkflowFile,
  main,
  scanCompose,
  scanDockerfile,
  scanWorkflow,
} from './images-pinned.mjs'
import { slashes, UsageError } from './shared.mjs'
import { capture, DIGEST, gitRepo, ownWorkflows } from './testing.mjs'

const refs = (findings) => findings.map((f) => f.ref)

describe('an image reference', () => {
  it('passes only with an @sha256 digest, with or without a tag', () => {
    assert.equal(checkImage(`node:26.12.0-alpine@${DIGEST}`), null)
    assert.equal(checkImage(`quay.io/keycloak/keycloak@${DIGEST}`), null)
    assert.match(checkImage('node:26-alpine'), /no @sha256 digest/)
    assert.match(checkImage('node'), /no @sha256 digest/)
    assert.match(checkImage('node@sha256:abc'), /no @sha256 digest/)
  })

  it('fails while it still holds a variable, because what it pulls is unknown', () => {
    assert.match(checkImage(`node:\${TAG}@${DIGEST}`), /unresolved variable/)
  })
})

describe('a Dockerfile', () => {
  it('needs a digest on the syntax directive and on every base image', () => {
    const text = [
      '# syntax=docker/dockerfile:1.28.0',
      '',
      '# A comment after the directives is just a comment: # syntax=ignored:1',
      `FROM node:26.12.0-alpine@${DIGEST} AS node`,
      'FROM --platform=$BUILDPLATFORM nginxinc/nginx-unprivileged:1.30.6-alpine AS runtime',
    ].join('\n')
    assert.deepEqual(
      scanDockerfile(text).map((f) => [f.line, f.ref]),
      [
        [1, 'docker/dockerfile:1.28.0'],
        [5, 'nginxinc/nginx-unprivileged:1.30.6-alpine'],
      ],
    )
  })

  it('accepts a pinned syntax directive', () => {
    assert.deepEqual(scanDockerfile(`# syntax=docker/dockerfile:1.28.0@${DIGEST}\nFROM scratch\n`), [])
  })

  it('lets FROM scratch and earlier stages through, but not a stage that names itself', () => {
    const text = [
      `FROM node:26.12.0-alpine@${DIGEST} AS node`,
      'FROM node AS deps',
      'from DEPS as build',
      'FROM scratch',
      'FROM later AS later',
    ].join('\n')
    assert.deepEqual(refs(scanDockerfile(text)), ['later'])
  })

  it('resolves ARG defaults declared before the first FROM', () => {
    const pinned = `ARG BASE=node:26.12.0-alpine@${DIGEST}\nFROM \${BASE}\n`
    assert.deepEqual(scanDockerfile(pinned), [])
    const unpinned = 'ARG TAG="26-alpine"\nFROM node:$TAG\n'
    assert.deepEqual(refs(scanDockerfile(unpinned)), ['node:26-alpine'])
    const unknown = 'ARG TAG\nFROM node:${TAG}\n'
    assert.match(scanDockerfile(unknown)[0].reason, /unresolved variable/)
  })

  it('checks COPY --from and RUN --mount from= images, not stage names or indexes', () => {
    const text = [
      `FROM node:26.12.0-alpine@${DIGEST} AS build`,
      'COPY --from=build /app/dist /dist',
      'COPY --from=0 /a /b',
      'COPY --from=ghcr.io/astral-sh/uv:0.13.1 /uv /bin/uv',
      `COPY --from=ghcr.io/astral-sh/uv:0.13.1@${DIGEST} /uvx /bin/uvx`,
      'RUN --mount=type=cache,target=/root/.cache true',
      'RUN --mount=type=bind,from=busybox:1.37,source=/bin,target=/b true',
      'RUN --mount=type=bind,from=build,source=/x,target=/y true',
    ].join('\n')
    assert.deepEqual(refs(scanDockerfile(text)), ['ghcr.io/astral-sh/uv:0.13.1', 'busybox:1.37'])
  })

  it('reads an instruction split over continuation lines, reporting its first line', () => {
    const text = 'FROM \\\n  # a comment inside the continuation\n  node:26-alpine \\\n  AS node\n'
    assert.deepEqual(
      scanDockerfile(text).map((f) => [f.line, f.ref]),
      [[1, 'node:26-alpine']],
    )
  })
})

describe('a Compose file', () => {
  it('needs a digest on every image:, with ${VAR:-default} resolved to its default', () => {
    const text = [
      'services:',
      '  db:',
      `    image: postgres:18.6-alpine@${DIGEST} # pinned`,
      '  cache:',
      '    image: "valkey/valkey:9.1.2-alpine"',
      '  idp:',
      `    image: \${KEYCLOAK_IMAGE:-quay.io/keycloak/keycloak:26.8.1@${DIGEST}}`,
      '  tempo:',
      '    image: grafana/tempo:${TEMPO_TAG}',
      '  app:',
      '    build: ./frontend',
    ].join('\n')
    assert.deepEqual(
      scanCompose(text).map((f) => [f.line, f.ref]),
      [
        [5, 'valkey/valkey:9.1.2-alpine'],
        [9, 'grafana/tempo:${TEMPO_TAG}'],
      ],
    )
  })

  it('may name the image that it builds itself, which cannot have a digest', () => {
    const text = [
      'services:',
      '  api:',
      '    image: our-api',
      '    build:',
      '      context: .',
      '  worker:',
      '    build: .',
      '',
      '    image: our-worker',
      '  db:',
      '    image: postgres:18',
    ].join('\n')
    assert.deepEqual(refs(scanCompose(text)), ['postgres:18'])
  })

  it('is read inside a Dockerfile that is written in it', () => {
    const text = [
      'services:',
      '  tool:',
      '    build:',
      '      dockerfile_inline: |',
      '        FROM alpine:3 AS base',
      '        FROM base',
      '      context: .',
      '  other:',
      '    build:',
      '      dockerfile_inline: "FROM alpine:3"',
    ].join('\n')
    assert.deepEqual(
      scanCompose(text).map((f) => [f.line, f.ref]),
      [
        [5, 'alpine:3'],
        [10, 'dockerfile_inline: "FROM alpine:3"'],
      ],
    )
  })
})

describe('a Compose file it cannot read', () => {
  // Flow mappings and quoted keys are valid YAML. A pinning gate must not pass an image it never
  // read, so those lines fail with a pointer to the form it does read.
  it('fails an image: in a flow mapping or under a quoted key, pinned or not', () => {
    const text = [
      'services:',
      '  db: { image: postgres:18.6-alpine, restart: always }',
      `  cache: {image: valkey/valkey:9.1.2-alpine@${DIGEST}}`,
      '  idp:',
      '    "image": quay.io/keycloak/keycloak:26.8.1',
      '  app:',
      '    labels:',
      '      - "image: a label, not a key"',
      '    command: ["sh", "-c", "echo image: none"]',
    ].join('\n')
    const findings = scanCompose(text)
    assert.deepEqual(
      findings.map((f) => f.line),
      [2, 3, 5],
    )
    for (const f of findings) assert.match(f.reason, /block style/)
  })
})

describe('a workflow', () => {
  const workflow = (image) =>
    [
      'env:',
      `  TRIVY_IMAGE: ${image}`,
      'jobs:',
      '  test:',
      `    container: ${image}`,
      '    services:',
      '      postgres:',
      `        image: ${image}`,
      '    steps:',
      '      - run: docker run --rm "$SEMGREP_IMAGE" semgrep scan',
      '        env:',
      `          SEMGREP_IMAGE: ${image}`,
      '          NOT_AN_IMAGE_TAG: v1',
    ].join('\n')

  it('needs a digest on every service, job container and *_IMAGE env value', () => {
    assert.deepEqual(scanWorkflow(workflow(`postgres:18.6@${DIGEST}`)), [])
    assert.deepEqual(
      scanWorkflow(workflow('postgres:18.6')).map((f) => f.where),
      [
        'workflow.env.TRIVY_IMAGE',
        'jobs.test.container',
        'jobs.test.services.postgres.image',
        'jobs.test.steps[0].env.SEMGREP_IMAGE',
      ],
    )
  })

  it('reads a container given as a mapping, and fails one it cannot read', () => {
    const text = (container) => `jobs:\n  a:\n    container:\n      image: ${container}\n`
    assert.deepEqual(refs(scanWorkflow(text('node:26'))), ['node:26'])
    assert.match(scanWorkflow('jobs: [\n')[0].reason, /cannot be read/)
    const service = 'jobs:\n  a:\n    services:\n      db:\n        image: [x]\n'
    assert.match(scanWorkflow(service)[0].reason, /not a plain image/)
  })

  it("holds for every one of this repository's own", () => {
    for (const [name, text] of Object.entries(ownWorkflows())) assert.deepEqual(scanWorkflow(text), [], name)
  })
})

describe('the command', () => {
  const found = (root) => defaultFiles(root).map((file) => slashes(relative(root, file)))

  it('knows a Dockerfile, a Compose file and a workflow by name', () => {
    const dockerfiles = [
      'Dockerfile',
      'Dockerfile.sandbox',
      'api.Dockerfile',
      'Dockerfile-worker',
      'Containerfile',
      'x.containerfile',
    ]
    for (const name of dockerfiles) assert.ok(isDockerfile(name), name)
    for (const name of ['Dockerfile-notes.md', 'Dockerfile.dockerignore', '.dockerignore'])
      assert.ok(!isDockerfile(name), name)
    const compose = [
      'compose.yaml',
      'docker-compose.yml',
      'compose.prod.yaml',
      'docker-compose-dev.yml',
      'compose_dev.yaml',
    ]
    for (const name of compose) assert.ok(isComposeFile(name), name)
    for (const name of ['composer.json', 'compose.md', 'composed.yaml']) assert.ok(!isComposeFile(name), name)
    assert.ok(isWorkflowFile('.github/workflows/ci.yml') && !isWorkflowFile('docs/workflows/ci.yml'))
  })

  it('leaves out what git ignores: dependencies, build output, the worktrees of other slices', () => {
    const root = gitRepo({
      '.gitignore': 'node_modules/\ndist/\n.claude/worktrees/\n',
      'compose.yaml': '',
      'build/package/Dockerfile': '',
      'infra/docker/web.Dockerfile': '',
      '.github/workflows/ci.yml': '',
      'frontend/node_modules/pkg/Dockerfile': '',
      'frontend/dist/compose.yaml': '',
      '.claude/worktrees/S-002/compose.yaml': '',
    })
    assert.deepEqual(found(root), [
      '.github/workflows/ci.yml',
      'build/package/Dockerfile',
      'compose.yaml',
      'infra/docker/web.Dockerfile',
    ])
  })

  it('exits 1 and names each unpinned image, whatever kind of file it is in', async () => {
    const root = gitRepo({
      'compose.yaml': 'services:\n  db:\n    image: postgres:18\n',
      Dockerfile: 'FROM node:26\n',
      '.github/workflows/ci.yml': 'jobs:\n  a:\n    container: node:26\n',
    })
    const { code, err } = await capture(() => main([], root))
    assert.equal(code, 1)
    assert.deepEqual(err.split('\n'), [
      '.github/workflows/ci.yml jobs.a.container: node:26 has no @sha256 digest',
      'Dockerfile:1: node:26 has no @sha256 digest',
      'compose.yaml:3: postgres:18 has no @sha256 digest',
    ])
  })

  it('passes a repository that has no image yet, and refuses a file that does not exist', async () => {
    assert.equal((await capture(() => main([], gitRepo({ 'README.md': '' })))).code, 0)
    assert.throws(() => main(['nowhere.yaml']), UsageError)
  })
})
