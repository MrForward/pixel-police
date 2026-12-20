import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseEntry, parseHar } from '../src/signals.js'

const ga = 'https://www.google-analytics.com/g/collect?tid=G-EXAMPLE&'
const meta = 'https://www.facebook.com/tr/?id=123&'
const ads = 'https://www.googleadservices.com/pagead/conversion/456/?'
const time = '2026-02-10T10:11:12.123Z'
function hit(url, body) {
  return {
    request: { url, method: body ? 'POST' : 'GET', postData: body },
    response: { status: 204 },
    startedDateTime: time,
  }
}

test('GA4 reads ecommerce values and strips source paths, query, cookies, and unrelated IDs', () => {
  const entry = hit(
    ga +
      'en=purchase&ep.transaction_id=T%232&ep.event_id=e-1&epn.value=219.79&cu=usd&cid=PRIVATE&dl=PRIVATE',
  )
  entry._initiator = {
    stack: {
      callFrames: [
        {
          url: 'https://shop.test/PRIVATE/checkout.min.js?v=PRIVATE',
          lineNumber: 8,
        },
      ],
    },
  }
  entry.request.cookies = [{ name: 'session', value: 'PRIVATE' }]
  entry.response.content = { text: 'PRIVATE' }
  assert.deepEqual(parseEntry(entry), [
    {
      platform: 'GA4',
      destination: 'G-EXAMPLE',
      name: 'purchase',
      orderId: 'T#2',
      eventId: 'e-1',
      value: 219.79,
      currency: 'USD',
      time: Date.parse(time),
      status: 204,
      source: 'checkout.min.js:9',
    },
  ])
})

test('GA4 uses per-line event values, preserving defaults and order in a POST batch', () => {
  const url = ga.replace('www.', 'region1.') + 'cu=EUR'
  const events = parseEntry(
    hit(url, {
      text: 'en=begin_checkout\r\nen=purchase&epn.transaction_id=800&ep.value=9\n\nen=refund&cu=INR&epn.value=-1.25\n',
    }),
  )
  assert.deepEqual(
    events.map(({ name, orderId, value, currency }) => [
      name,
      orderId,
      value,
      currency,
    ]),
    [
      ['begin_checkout', null, null, 'EUR'],
      ['purchase', '800', 9, 'EUR'],
      ['refund', null, -1.25, 'INR'],
    ],
  )
})

test('GA4 POST parameters enrich one event without duplicating it', () => {
  const [event, ...others] = parseEntry(
    hit(ga + 'en=purchase', {
      params: [
        { name: 'ep.transaction_id', value: '00029' },
        { name: 'epn.value', value: '0' },
      ],
    }),
  )
  assert.equal(event.orderId, '00029')
  assert.equal(event.value, 0)
  assert.equal(event.currency, null)
  assert.deepEqual(others, [])
})

test('Meta keeps order and browser event IDs separate and filters unrelated user data', () => {
  const [event] = parseEntry(
    hit(
      meta +
        'ev=Purchase&cd%5Border_id%5D=INV42&cd[value]=99.95&cd[currency]=INR&eid=M-91&ud[em]=PRIVATE&fbp=PRIVATE',
    ),
  )
  assert.deepEqual(event, {
    platform: 'Meta',
    destination: '123',
    name: 'purchase',
    orderId: 'INV42',
    eventId: 'M-91',
    value: 99.95,
    currency: 'INR',
    time: Date.parse(time),
    status: 204,
    source: null,
  })
  assert.equal(parseEntry(hit(meta + 'ev=Purchase&eid=123'))[0].orderId, null)
})

test('Meta supports POST bodies, nested custom data, and standard names', () => {
  const body = new URLSearchParams({
    ev: 'AddToCart',
    cd: JSON.stringify({ value: 5, currency: 'CAD', transaction_id: 809 }),
  })
  const [event] = parseEntry(hit(meta, { text: String(body) }))
  assert.equal(event.name, 'add_to_cart')
  assert.equal(event.orderId, '809')
  assert.equal(event.value, 5)
  assert.equal(event.currency, 'CAD')
  assert.equal(
    parseEntry(hit(meta + 'ev=PageView&cd=broken'))[0].name,
    'page_view',
  )
})

test('Google Ads requires a conversion action and keeps each label distinct', () => {
  const action = 'label=Sale_1-Q&oid=INV-382&value=1e2&currency_code=GBP'
  const [event] = parseEntry(hit(ads + action))
  assert.deepEqual(event, {
    platform: 'Google Ads',
    destination: 'AW-456/Sale_1-Q',
    name: 'conversion',
    orderId: 'INV-382',
    eventId: null,
    value: 100,
    currency: 'GBP',
    time: Date.parse(time),
    status: 204,
    source: null,
  })
  const [other] = parseEntry(
    hit(
      'https://www.google.com/pagead/1p-conversion/456?label=Sale_2&order_id=INV-382',
    ),
  )
  assert.notEqual(other.destination, event.destination)
  assert.equal(other.orderId, 'INV-382')
  assert.equal(
    parseEntry(hit(ads + 'label=Sale_1&oid=GG_abc'))[0].orderId,
    null,
  )
  assert.deepEqual(parseEntry(hit(ads + 'oid=INV-382')), [])
})

test('ignores preflights, lookalike hosts, other paths and missing identifiers', () => {
  const urls = [
    ga.replace('.com/', '.com.evil.test/') + 'en=purchase',
    ga.replace('www.', 'other.') + 'en=purchase',
    ga.replace('/g/collect', '/unrelated/g/collect') + 'en=purchase',
    'https://www.google-analytics.com/g/collect?en=purchase',
    'https://www.facebook.com/tr?ev=Purchase',
    meta.replace('/tr/', '/track/') + 'ev=Purchase',
    meta.replace('www.', 'bad.www.') + 'ev=Purchase',
    meta.replace('facebook.com', 'facebook.com@another.test') + 'ev=Purchase',
    ads.replace('conversion', 'viewthroughconversion') + 'label=Sale',
    ads.replace('conversion', '1p-user-list') + 'label=Sale',
    'not a URL',
  ]
  for (const url of urls) assert.deepEqual(parseEntry(hit(url)), [], url)
  const preflight = hit(meta + 'ev=Purchase')
  preflight.request.method = 'OPTIONS'
  assert.deepEqual(parseEntry(preflight), [])
})

test('does not treat invalid or blank numbers as zero and suppresses unsafe IDs', () => {
  for (const bad of ['NaN', '', '%20', '4.9USD', 'Infinity', '1e999', '0x10']) {
    const [event] = parseEntry(
      hit(
        ga +
          'en=purchase&epn.value=' +
          bad +
          '&cu=123&ep.transaction_id=test%40example.com&ep.event_id=%3Cscript%3E',
      ),
    )
    assert.equal(event.value, null)
    assert.equal(event.orderId, null)
    assert.equal(event.eventId, null)
    assert.equal(event.currency, null)
  }
  assert.equal(
    parseEntry(hit(ga + 'en=purchase&ep.transaction_id=undefined'))[0].orderId,
    null,
  )
})

test('HAR wrapper and direct DevTools logs accept failed attempts and malformed neighbors', () => {
  const blocked = {
    request: {
      url: 'https://facebook.com/tr',
      queryString: [
        { name: 'id', value: '55' },
        { name: 'ev', value: 'Purchase' },
      ],
    },
  }
  blocked._initiator = {
    url: 'https://test.example/user%40private.com.js',
    lineNumber: 1,
  }
  const rejected = hit(ga + 'en=purchase')
  rejected.response.status = 403
  const log = { entries: [null, {}, blocked, rejected] }
  assert.deepEqual(parseHar({ log }), parseHar(log))
  assert.deepEqual(
    parseHar(log).map((e) => [e.status, e.source, e.time]),
    [
      [0, null, 0],
      [403, null, Date.parse(time)],
    ],
  )
  assert.deepEqual(parseHar({ log: { entries: [] } }), [])
  assert.throws(() => parseHar({}), /HAR/)
})
