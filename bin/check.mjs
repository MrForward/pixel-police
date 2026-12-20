#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { parseHar } from '../src/signals.js'
import { audit } from '../src/audit.js'

const usage = `Pixel Police checkout check
node bin/check.mjs [--expect GA4|Meta|GoogleAds] [--strict] [--json] recording.har
Repeat --expect to require multiple platforms. Use --strict to fail on any issue.`

const names = new Map([
  ['GA4', 'GA4'],
  ['Meta', 'Meta'],
  ['GoogleAds', 'Google Ads'],
])
const json = process.argv.slice(2).includes('--json')

function invalid(error) {
  // Never echo input paths, command arguments or parser exceptions into CI logs.
  if (json) console.log(JSON.stringify({ ok: false, error }))
  else console.error(error + '\n' + usage)
  process.exitCode = 2
}

function summary({ hits, extra, issues, amounts }, expected, strict) {
  const successful = hits.filter((hit) => hit.status >= 200 && hit.status < 300)
  const missing = expected.filter(
    (name) => !successful.some((hit) => hit.platform === name),
  )
  const groups = new Map()
  for (const { platform, kind } of issues) {
    const key = [platform, kind].join('|')
    if (!groups.has(key)) groups.set(key, { platform, kind, count: 0 })
    groups.get(key).count++
  }
  const failures = []
  if (!successful.length)
    failures.push('No purchase or conversion hit returned HTTP 2xx.')
  if (extra > 0) failures.push('Repeated purchase hits detected.')
  if (missing.length)
    failures.push('Missing HTTP 2xx hits for ' + missing.join(', ') + '.')
  if (strict && issues.length)
    failures.push('Strict mode requires zero issues.')
  return {
    ok: failures.length === 0,
    hits: hits.length,
    successful: successful.length,
    extra,
    amounts,
    missing,
    issues: [...groups.values()],
    failures,
  }
}

function print(result) {
  if (json) return console.log(JSON.stringify(result))
  console.log('Pixel Police  ' + (result.ok ? 'PASS' : 'FAIL'))
  console.log(
    result.successful +
      '/' +
      result.hits +
      ' checkout hits returned HTTP 2xx. ' +
      result.extra +
      ' repeated purchase hits.',
  )
  if (result.amounts.length)
    console.log('Repeated payload value  ' + result.amounts.join(', '))
  for (const { platform, kind, count } of result.issues)
    console.log([platform, kind, count].join('  '))
  for (const failure of result.failures) console.log(failure)
}

async function main() {
  let args
  try {
    args = parseArgs({
      options: {
        json: { type: 'boolean' },
        strict: { type: 'boolean' },
        expect: { type: 'string', multiple: true },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
    })
  } catch {
    return invalid('Check the command options.')
  }
  if (args.values.help) return console.log(usage)
  const expected = [...new Set(args.values.expect ?? [])].map((name) =>
    names.get(name),
  )
  if (expected.includes(undefined))
    return invalid('Choose GA4, Meta or GoogleAds.')
  if (args.positionals.length !== 1) return invalid('Specify one HAR file.')

  let report
  try {
    const text = await readFile(args.positionals[0], 'utf8')
    report = audit(parseHar(JSON.parse(text.replace(/^\uFEFF/, ''))))
  } catch {
    return invalid(
      'Unable to read or analyze the HAR. Check the file and its network log.',
    )
  }
  const result = summary(report, expected, args.values.strict)
  print(result)
  process.exitCode = result.ok ? 0 : 1
}

await main()
