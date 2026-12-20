import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { audit, missingTargets, ticket } from '../src/audit.js'
import { parseHar } from '../src/signals.js'
const fixture = (n) =>
  parseHar(
    JSON.parse(
      readFileSync(
        new URL('../recordings/' + n + '.har', import.meta.url),
        'utf8',
      ),
    ),
  )
const rows = fixture('duplicate')
const hit = rows[0]
test('one order fired three scripts but only two extra hits', () => {
  const r = audit(rows)
  assert.equal(r.extra, 2)
  assert.deepEqual(r.amounts, ['$258'])
  assert.equal(r.issues.length, 1)
  assert.equal(new Set(r.hits.map((h) => h.source)).size, 3)
  assert.match(ticket(r), /S3/)
  assert.doesNotMatch(
    ticket(r),
    /PP-1042|PIXEL42|checkout\.js|thank-you\.js|shop\.example/,
  )
})
test('do not collapse across platforms, properties, ID types or order IDs', () => {
  const r = audit([
    ...fixture('channels'),
    { ...hit, destination: 'G-123' },
    { ...hit, orderId: 'new' },
    { ...hit, orderId: null, eventId: hit.orderId },
  ])
  assert.equal(r.extra, 0)
  assert.equal(r.hits.length, 6)
})
test('bad HTTP status, no ID and conflicting prices have different outcomes', () => {
  const failed = audit(fixture('failed')),
    missing = audit(fixture('missing')),
    mix = audit(fixture('conflict'))
  assert.equal(failed.successful, 1)
  assert.equal(failed.extra, 0)
  assert.equal(missing.extra, 0)
  assert.equal(mix.extra, 1)
  for (const r of [failed, missing, mix]) {
    assert.ok(r.issues.length)
    assert.deepEqual(r.amounts, [])
  }
})
test('use Meta event ID when order ID absent and separate currencies', () => {
  const en = {
    ...hit,
    platform: 'Meta',
    orderId: null,
    eventId: 'evt',
    currency: 'EUR',
    value: 30,
  }
  const r = audit([en, en, ...rows])
  assert.equal(r.extra, 3)
  assert.deepEqual(r.amounts.sort(), ['$258', '€30'])
  assert.doesNotMatch(ticket(r), /evt/)
})
test('parallel Google Ads conversion transports do not imply repeated sales', () => {
  const h = fixture('channels').find((h) => h.platform === 'Google Ads')
  const r = audit([h, h, { ...hit, name: 'conversion' }])
  assert.equal(r.hits.length, 2)
  assert.equal(r.extra, 0)
  assert.equal(r.issues[0].kind, 'parallel')
})
test('a missing destination is visible on retest even after repeats disappear', () => {
  const previous = audit(rows),
    after = audit([])
  assert.equal(missingTargets(previous, after).length, 1)
  assert.match(ticket(after, { previous }), /no longer/)
  assert.equal(missingTargets(previous, audit(fixture('clean'))).length, 0)
})
