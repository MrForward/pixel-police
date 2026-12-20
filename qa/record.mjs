// Record traffic from a disposable shop. No request exits the isolated browser.
import { chromium } from 'playwright'
import { writeFile, readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { audit } from '../src/audit.js'
import { parseHar } from '../src/signals.js'
const id = 'PP-1042'
const ga = (order = id, value = 129) =>
  'https://www.google-analytics.com/g/collect?v=2&tid=G-PIXEL42&en=purchase&ep.transaction_id=' +
  order +
  '&epn.value=' +
  value +
  '&cu=USD'
const meta =
  'https://www.facebook.com/tr/?id=10420042&ev=Purchase&cd[order_id]=' +
  id +
  '&cd[currency]=USD&cd[value]=129&eid=evt-1042'
const ads =
  'https://www.googleadservices.com/pagead/conversion/1234567/?label=OrderPaid&oid=' +
  id +
  '&currency_code=USD&value=129'
const origin = 'https://shop.example'
const scenarios = {
  duplicate: [
    [ga(), 204, 'checkout'],
    [ga(), 204, 'tag-manager'],
    [ga(), 204, 'thank-you'],
  ],
  clean: [[ga(), 204, 'checkout']],
  channels: [
    [ga(), 204, 'checkout'],
    [meta, 200, 'social'],
    [ads, 204, 'ads'],
  ],
  missing: [
    [ga(''), 204, 'checkout'],
    [ga(''), 204, 'thank-you'],
  ],
  failed: [
    [ga(), 503, 'checkout'],
    [ga(), 204, 'retry'],
  ],
  conflict: [
    [ga(), 204, 'checkout'],
    [ga(id, 99), 204, 'thank-you'],
  ],
}
await mkdir('recordings', { recursive: true })
await mkdir('dist/qa', { recursive: true })
const b = await chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSERS_PATH ? 'chromium' : 'chrome',
})
try {
  for (const [name, list] of Object.entries(scenarios)) {
    const path = 'dist/qa/' + name + '.har'
    const c = await b.newContext({
      serviceWorkers: 'block',
      recordHar: { path, content: 'omit' },
    })
    const p = await c.newPage()
    const cd = await c.newCDPSession(p)
    await cd.send('Network.enable')
    const stacks = []
    cd.on('Network.requestWillBeSent', (e) => {
      if (!e.request.url.startsWith(origin))
        stacks.push(e.initiator.stack?.callFrames?.[0])
    })
    let k = 0
    await c.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin) {
        if (url.pathname === '/')
          return route.fulfill({
            contentType: 'text/html',
            body:
              '<!doctype html><button id="pay">Complete test order</button>' +
              list
                .map(([, , s]) => '<script src="/' + s + '.js"></script>')
                .join(''),
          })
        const index = list.findIndex(
          ([, , s]) => '/' + s + '.js' === url.pathname,
        )
        if (index < 0) return route.fulfill({ status: 404 })
        return route.fulfill({
          contentType: 'application/javascript',
          body:
            'document.querySelector("#pay").addEventListener("click",()=>{\n  setTimeout(()=>{\n    fetch(' +
            JSON.stringify(list[index][0] + '&_s=' + (index + 1)) +
            ',{mode:"no-cors",cache:"no-store"}).then(()=>window.sent=(window.sent||0)+1)\n  },' +
            index * 130 +
            ')\n})',
        })
      }
      return route.fulfill({ status: list[k++][1], body: '' })
    })
    await p.goto(origin)
    await p.click('#pay')
    await p.waitForFunction((n) => window.sent === n, list.length, {
      timeout: 5000,
    })
    await c.close()
    const raw = JSON.parse(await readFile(path, 'utf8'))
    const entries = raw.log.entries.filter(
      (e) => new URL(e.request.url).origin !== origin,
    )
    assert.equal(entries.length, list.length)
    // Keep request metadata only. Attach the actual Chrome initiator for each hit.
    const recording = {
      log: {
        version: '1.2',
        creator: {
          name: 'Pixel Police isolated checkout / Playwright',
          version: '1',
        },
        comment:
          'Test traffic recorded with intercepted responses. No live merchant or ad platform.',
        entries: entries.map((e, i) => ({
          startedDateTime: e.startedDateTime,
          time: e.time,
          request: {
            method: e.request.method,
            url: e.request.url,
            httpVersion: 'HTTP/1.1',
            cookies: [],
            headers: [],
            queryString: e.request.queryString,
            headersSize: -1,
            bodySize: 0,
          },
          response: {
            status: e.response.status,
            statusText: e.response.statusText,
            httpVersion: 'HTTP/1.1',
            cookies: [],
            headers: [],
            content: { size: 0, mimeType: 'text/plain' },
            redirectURL: '',
            headersSize: -1,
            bodySize: 0,
          },
          cache: {},
          timings: e.timings,
          _initiator: {
            type: 'script',
            stack: {
              callFrames: [
                { url: stacks[i].url, lineNumber: stacks[i].lineNumber },
              ],
            },
          },
        })),
      },
    }
    const result = audit(parseHar(recording))
    assert.equal(result.hits.length, list.length)
    assert.equal(
      result.extra,
      name === 'duplicate' ? 2 : name === 'conflict' ? 1 : 0,
    )
    console.log(
      name,
      result.hits.map((h) => [
        h.time - result.hits[0].time,
        h.source,
        h.status,
      ]),
      result.amounts,
    )
    await writeFile(
      'recordings/' + name + '.har',
      JSON.stringify(recording, null, 2),
    )
  }
} finally {
  await b.close()
}
