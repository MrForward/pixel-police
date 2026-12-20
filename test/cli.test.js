import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const cli = fileURLToPath(new URL('../bin/check.mjs', import.meta.url))
const ga =
  'https://www.google-analytics.com/g/collect?tid=G-PRIVATE&en=purchase&ep.transaction_id=HIDDEN-41&epn.value=129&cu=USD'
const meta =
  'https://www.facebook.com/tr/?id=333777999&ev=Purchase&cd[order_id]=HIDDEN-41&cd[value]=129&cd[currency]=USD&eid=SECRET-1'
const ads =
  'https://www.googleadservices.com/pagead/conversion/111222333/?label=PRIVATE&oid=HIDDEN-41&value=129&currency_code=USD'

function hit(url, status = 204, ms = 0) {
  return {
    startedDateTime: new Date(Date.UTC(2026, 0, 1) + ms).toISOString(),
    request: {
      method: 'GET',
      url,
      headers: [{ name: 'Cookie', value: 'SECRET-COOKIE' }],
    },
    response: { status },
    _initiator: {
      stack: {
        callFrames: [
          { url: 'https://store.example/PRIVATE.js', lineNumber: 4 },
        ],
      },
    },
  }
}

function run(input, ...options) {
  const dir = mkdtempSync(join(tmpdir(), 'pp-cli-'))
  try {
    const file = join(dir, 'SECRET-recording.har')
    if (input !== null)
      writeFileSync(
        file,
        typeof input === 'string'
          ? input
          : JSON.stringify({ log: { entries: input } }),
      )
    const output = spawnSync(process.execPath, [cli, file, ...options], {
      encoding: 'utf8',
    })
    assert.ifError(output.error)
    assert.doesNotMatch(
      output.stdout + output.stderr,
      /PRIVATE|SECRET|HIDDEN|333777999|111222333|https?:|\.har\b.*SECRET|pp-cli-/,
    )
    return {
      status: output.status,
      stdout: output.stdout,
      stderr: output.stderr,
      data: options.includes('--json') ? JSON.parse(output.stdout) : null,
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('one transaction across three platforms passes all requested checks', () => {
  const result = run(
    [hit(ga), hit(meta), hit(ads)],
    '--expect',
    'GA4',
    '--expect',
    'Meta',
    '--expect',
    'GoogleAds',
    '--json',
  )
  assert.equal(result.status, 0)
  assert.equal(result.data.ok, true)
  assert.equal(result.data.successful, 3)
  assert.equal(result.data.extra, 0)
  assert.deepEqual(result.data.missing, [])
})

test('repeated purchases fail and report only aggregate details', () => {
  const entries = [hit(ga), hit(ga, 200, 100), hit(ga, 200, 200)]
  const result = run(entries, '--json')
  assert.equal(result.status, 1)
  assert.equal(result.data.extra, 2)
  assert.match(result.data.amounts.join(), /258/)
  assert.ok(result.data.issues.length)
  for (const issue of result.data.issues)
    assert.deepEqual(Object.keys(issue).sort(), ['count', 'kind', 'platform'])
  const human = run(entries)
  assert.equal(human.status, 1)
  assert.match(human.stdout, /FAIL/)
  assert.match(human.stdout, /258/)
})

test('absence, blocked purchases and non-purchase traffic cannot pass', () => {
  for (const entries of [
    [],
    [hit(ga, 0)],
    [hit(ga, 302)],
    [hit(ga, 503)],
    [hit(ga.replace('purchase', 'page_view'))],
  ]) {
    const result = run(entries, '--json')
    assert.equal(result.status, 1)
    assert.equal(result.data.successful, 0)
  }
})

test('missing expected platforms fail even if other platforms succeeded', () => {
  const result = run(
    [hit(ga), hit(meta, 400)],
    '--expect',
    'GA4',
    '--expect',
    'Meta',
    '--json',
  )
  assert.equal(result.status, 1)
  assert.deepEqual(result.data.missing, ['Meta'])
})

test('strict mode also fails on issues that the default policy allows', () => {
  const entries = [hit(ga), hit(meta, 503)]
  assert.equal(run(entries).status, 0)
  const result = run(entries, '--strict', '--json')
  assert.equal(result.status, 1)
  assert.equal(result.data.extra, 0)
  assert.ok(result.data.issues.length)
  assert.equal(run([hit(ga)], '--strict').status, 0)
})

test('invalid files or options exit 2 without logging private data', () => {
  for (const [input, ...args] of [
    [null],
    ['SECRET is not JSON'],
    ['{"log":{}}'],
    [[], '--expect', 'SECRET'],
    [[], '--SECRET'],
  ]) {
    const result = run(input, '--json', ...args)
    assert.equal(result.status, 2)
    assert.equal(result.data.ok, false)
    assert.ok(result.data.error)
  }
  assert.equal(run(null).status, 2)
})
