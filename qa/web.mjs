import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
const base = process.argv[2] || 'http://127.0.0.1:5297/'
const b = await chromium.launch({ channel: 'chrome' })
try {
  for (const width of [1360, 390]) {
    const page = await b.newPage({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    })
    const errors = []
    page.setDefaultTimeout(6500)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(base, { waitUntil: 'networkidle' })
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = async (name) => btn(name).click()
    const sees = (text) =>
      page.getByText(text, { exact: false }).first().waitFor()
    const end = () => sees('Replay complete')
    const download = async (locator) => {
      const next = page.waitForEvent('download')
      await locator.click()
      return readFile(await (await next).path())
    }
    const file = async (name) =>
      page
        .locator('input[type=file]')
        .setInputFiles('recordings/' + name + '.har')
    const checkWidth = async () =>
      assert.equal(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
        true,
      )
    await end()
    await checkWidth()
    await click('Replay checkout')
    await end()
    await sees('$258 in repeated value')
    await page.locator('.hit').nth(1).click()
    await sees('G-PIXEL42')
    await click('Close')
    await click('Test fix')
    await sees('Fixed in the test shop')
    await sees('3 hits → 1 hit')
    await click('Reset')
    await end()
    for (const [scenario, needle, count] of [
      ['conflict', 'Inconsistent', 2],
      ['failed', 'HTTP 503', 2],
      ['missing', 'No order ID', 2],
      ['channels', 'No repeats detected', 3],
      ['clean', 'No repeats detected', 1],
    ]) {
      await page.selectOption('#scenario', scenario)
      await end()
      await sees(needle)
      assert.equal(await page.locator('.hit').count(), count)
      await checkWidth()
    }
    await page.locator('.chrome').click()
    const zip = await download(page.getByText('Download ZIP'))
    const files = unzipSync(zip)
    assert.ok(files['manifest.json'])
    for (const [name, data] of Object.entries(files))
      assert.deepEqual(
        Buffer.from(data),
        await readFile('dist/extension/' + name),
      )
    await click('Close')
    await click('Audit my HAR')
    const example = await download(page.getByText('Try the sample recording'))
    assert.equal(JSON.parse(example).log.entries.length, 3)
    const outbound = []
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) outbound.push(r.url())
    })
    await page
      .locator('input[type=file]')
      .setInputFiles({
        name: 'bad.har',
        mimeType: 'application/json',
        buffer: Buffer.from('not a file'),
      })
    await page.getByRole('alert').waitFor()
    await file('duplicate')
    await sees('2 repeats detected')
    await click('View report')
    const report = await download(btn('Save .txt'))
    assert.match(report.toString(), /\$258/)
    assert.doesNotMatch(report.toString(), /PP-1042|PIXEL42|https?:|\.js/)
    await click('Close')
    async function compare(name) {
      const pending = page.waitForEvent('filechooser')
      await click('Compare a retest')
      await (await pending).setFiles('recordings/' + name + '.har')
    }
    await compare('clean')
    await sees('No repeats detected')
    await sees('Before')
    await checkWidth()
    await compare('channels')
    await sees('Meta')
    await compare('clean')
    await sees('A destination dropped out')
    await click('Clear')
    await sees('Record a checkout')
    assert.deepEqual(outbound, [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      base,
      width,
      '6 lab scenarios, reset, ZIP byte check, recording import, report privacy, retest, missing destination, zero requests during audit.',
    )
    await page.close()
  }
} finally {
  await b.close()
}
