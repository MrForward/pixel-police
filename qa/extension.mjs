// Install with npx playwright install chromium --no-shell, then npm run extension.
// Run with node qa/extension.mjs [optional-output.png]. No live analytics traffic.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import {
  access,
  writeFile,
  mkdtemp,
  readFile,
  unlink,
  rmdir,
} from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const extension = resolve('dist/extension')
await access(resolve(extension, 'manifest.json'))

async function until(label, probe) {
  const end = Date.now() + 12000
  while (Date.now() < end) {
    const value = await probe()
    if (value) return value
    await delay(100)
  }
  throw new Error('Timed out waiting for ' + label)
}

// Playwright does not list the browser's own DevTools frame in context.pages().
// Attach to its target in this temporary browser to operate the real panel UI.
async function attach(client, targetId) {
  const { sessionId } = await client.send('Target.attachToTarget', {
    targetId,
    flatten: false,
  })
  let serial = 0
  const tasks = new Map()
  client.on('Target.receivedMessageFromTarget', (event) => {
    if (event.sessionId !== sessionId) return
    const response = JSON.parse(event.message)
    tasks.get(response.id)?.(response)
  })
  async function send(method, params = {}) {
    const id = ++serial
    let timer
    const result = new Promise((resolve, reject) => {
      tasks.set(id, resolve)
      timer = setTimeout(
        () => reject(Error('DevTools timed out on ' + method)),
        8000,
      )
    })
    try {
      await client.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      })
      const reply = await result
      if (reply.error) throw Error(reply.error.message)
      return reply.result
    } finally {
      clearTimeout(timer)
      tasks.delete(id)
    }
  }
  async function evaluate(expression) {
    const { exceptionDetails, result } = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    })
    if (exceptionDetails)
      throw Error(
        exceptionDetails.exception?.description || exceptionDetails.text,
      )
    return result.value
  }
  return { send, evaluate }
}

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  viewport: null,
  args: [
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
    '--auto-open-devtools-for-tabs',
    '--host-resolver-rules=MAP * ~NOTFOUND',
  ],
})
try {
  const tab = ctx.pages()[0]
  const intercepted = []
  // Every inspected-tab request is fulfilled locally or aborted. Use three
  // separate scripts so that the captured stack traces are independently useful.
  const sources = ['checkout', 'analytics', 'receipt']
  await tab.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'shop.example') {
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><title>Test order</title><button id="buy">Place test order</button>' +
            sources
              .map((name) => '<script src="/' + name + '.js"></script>')
              .join(''),
        })
      const file = url.pathname.slice(1, -3)
      if (sources.includes(file)) {
        const body = `document.querySelector('#buy').addEventListener('click', () => {
  fetch('https://www.google-analytics.com/g/collect?v=2&tid=G-PPQA&en=purchase&ep.transaction_id=QA-41&epn.value=129&cu=USD&_s=${sources.indexOf(file) + 1}',{mode:'no-cors'})
})`
        return route.fulfill({ contentType: 'text/javascript', body })
      }
    }
    if (
      url.hostname === 'www.google-analytics.com' &&
      url.pathname === '/g/collect'
    ) {
      intercepted.push(url.searchParams.get('tid'))
      return route.fulfill({ status: 204 })
    }
    return route.abort()
  })
  await tab.goto('https://shop.example/')
  const client = await ctx.browser().newBrowserCDPSession()
  async function target(prefix, suffix = '') {
    return until(prefix + suffix, async () => {
      const { targetInfos } = await client.send('Target.getTargets')
      return targetInfos.find(
        (t) => t.url.startsWith(prefix) && t.url.endsWith(suffix),
      )?.targetId
    })
  }
  const dev = await attach(client, await target('devtools://'))
  await target('chrome-extension://', '/devtools.html')
  // The extension tab often lives inside Chromium's native overflow menu.
  // Select that registered tab through DevTools' own panel switcher.
  await until('Pixel Police tab', () =>
    dev.evaluate(`(async()=>{
    const ui=await import('./ui/legacy/legacy.js')
    const view=ui.InspectorView.InspectorView.instance()
    const tab=view.tabbedPane.tabIds().find(id=>id.startsWith('chrome-extension://')&&id.endsWith('PixelPolice'))
    if(!tab)return false
    ui.DockController.DockController.instance().setDockSide('undocked')
    await view.showPanel(tab)
    return true
  })()`),
  )
  await dev.send('Emulation.setDeviceMetricsOverride', {
    width: 1150,
    height: 540,
    deviceScaleFactor: 1,
    mobile: false,
  })
  const panel = await attach(
    client,
    await target('chrome-extension://', '/panel.html'),
  )
  const read = () => panel.evaluate('document.body.innerText')
  const click = (label) =>
    panel.evaluate(
      `Array.from(document.querySelectorAll('button')).find(b=>b.innerText===${JSON.stringify(label)}).click()`,
    )
  await until('panel loaded', () =>
    panel.evaluate(
      "document.readyState==='complete' && Boolean(document.querySelector('#start')?.onclick)",
    ),
  )
  await click('Start capture')
  assert.match(await read(), /Recording/)
  await tab.getByRole('button', { name: 'Place test order' }).click()
  await until(
    'three purchase rows',
    async () => ((await read()).match(/QA-41/g) || []).length === 3,
  )
  await click('Stop capture')
  const evidence = await read()
  console.log(evidence)
  assert.deepEqual(intercepted, ['G-PPQA', 'G-PPQA', 'G-PPQA'])
  assert.match(
    evidence,
    /3 purchase \/ conversion hits.*2 repeats.*\$258 repeated value/,
  )
  assert.equal(evidence.match(/\$129/g)?.length, 3)
  assert.equal(evidence.match(/\t204\t/g)?.length, 3)
  for (const file of sources) assert.ok(evidence.includes(file + '.js:2'))
  if (process.argv[2]) {
    await delay(300)
    const { data } = await dev.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(process.argv[2], Buffer.from(data, 'base64'))
  }
  await tab.getByRole('button', { name: 'Place test order' }).click()
  await until('three more requests after Stop', () => intercepted.length === 6)
  await delay(250)
  assert.equal(await read(), evidence)
  // Inspect the file Chrome writes, rather than calling the report builder.
  const folder = await mkdtemp(resolve(tmpdir(), 'pixel-police-'))
  const filename = resolve(folder, 'pixel-police-report.txt')
  await client.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: folder,
  })
  await click('Save report')
  const report = await until('report download', () =>
    readFile(filename, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error
      return ''
    }),
  )
  await unlink(filename)
  await rmdir(folder)
  assert.match(report, /2 repeated purchase hits.*\$258/)
  assert.doesNotMatch(report, /QA-41|G-PPQA|\.js|https?:/)
  await click('Clear')
  assert.doesNotMatch(await read(), /QA-41|\$258/)
  assert.equal(
    await panel.evaluate("document.querySelector('#export').disabled"),
    true,
  )
  // Identical orders to two different destinations must not be counted twice.
  await click('Start capture')
  await tab.evaluate(async () => {
    for (const destination of ['G-PPQA', 'G-OTHER']) {
      await fetch(
        'https://www.google-analytics.com/g/collect?v=2&tid=' +
          destination +
          '&en=purchase&ep.transaction_id=QA-41&epn.value=129&cu=USD',
        { mode: 'no-cors' },
      )
    }
  })
  await until('second destination', async () =>
    (await read()).includes('G-OTHER'),
  )
  await click('Stop capture')
  assert.match(await read(), /2 purchase \/ conversion hits.*0 repeats/)
  console.log(
    'PASS: actual DevTools panel, three requests from one click, stop, redacted report download, clear, distinct destinations.',
  )
} finally {
  await ctx.close()
}
