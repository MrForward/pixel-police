export const money = (value, currency) => {
  if (value == null) return 'No value'
  if (!currency) return value.toLocaleString('en-US') + ' (no currency)'
  return value.toLocaleString('en-US', {
    currency,
    style: 'currency',
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  })
}
const confirmed = (e) => e.status >= 200 && e.status < 300
// A receipt is a property-local key. Never join platforms, labels or event types.
// An absent ID, ambiguous status, or failed request is not evidence of a repeat.
export function audit(events) {
  const hits = events
    .filter((e) =>
      e.platform === 'Google Ads'
        ? e.name === 'conversion'
        : e.name === 'purchase',
    )
    .slice()
    .sort((a, b) => a.time - b.time)
  const groups = new Map(),
    issues = [],
    byCurrency = new Map(),
    labels = new Map()
  let extra = 0,
    successful = 0
  const flag = (kind, title, detail, fix, items) => {
    issues.push({
      kind,
      title,
      detail,
      fix,
      items,
      platform: items[0].platform,
    })
  }
  for (const h of hits) {
    if (!confirmed(h)) {
      labels.set(h, 'Unconfirmed')
      flag(
        'response',
        h.status ? 'HTTP ' + h.status : 'No response status',
        'This request is outside the 2xx tally. It may have failed, redirected, been blocked, or ended after recording stopped.',
        'Inspect its Network status, then repeat the test with consent granted and wait for requests to finish.',
        [h],
      )
      continue
    }
    successful++
    labels.set(h, 'Observed')
    if (h.value == null || !h.currency) {
      flag(
        'fields',
        'Incomplete value',
        'The event lacks a numeric value or currency. Its monetary impact cannot be established.',
        'Send a numeric purchase value and its three-letter currency together.',
        [h],
      )
    }
    const id = h.orderId
      ? ['order', h.orderId]
      : h.eventId
        ? ['event', h.eventId]
        : null
    if (!h.orderId && h.platform !== 'Meta') {
      flag(
        'order',
        'No order ID',
        'No stable order ID was visible in this hit.',
        'Pass a stable order ID from the order confirmation on each purchase. Do not generate a fresh ID on reload.',
        [h],
      )
    } else if (!id) {
      flag(
        'identity',
        'No matching ID',
        'This purchase has neither an order ID nor an event ID. It cannot be matched to another hit.',
        'Pass a stable event ID for this purchase. If using server events, verify the same ID there.',
        [h],
      )
    }
    if (!id) {
      labels.set(h, 'No ID')
      continue
    }
    const key = JSON.stringify([h.platform, h.destination, h.name, ...id])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(h)
  }
  for (const items of groups.values()) {
    if (items.length < 2) continue
    const h = items[0]
    if (h.platform === 'Google Ads') {
      flag(
        'parallel',
        'Repeated conversion traffic',
        'Google Ads can use multiple transport routes for one conversion. These hits are excluded from repeated purchase totals.',
        'Check the conversion action in Google Ads and compare order IDs across transport routes.',
        items,
      )
      items.forEach((e) => labels.set(e, 'Review'))
      continue
    }
    const n = items.length - 1
    extra += n
    labels.set(h, 'First hit')
    for (const hit of items.slice(1)) labels.set(hit, 'Repeat')
    const sameValue =
      h.value != null &&
      h.currency &&
      items.every((e) => e.currency === h.currency && e.value === h.value)
    if (sameValue)
      byCurrency.set(
        h.currency,
        (byCurrency.get(h.currency) || 0) + n * h.value,
      )
    const id = h.orderId ? 'order' : 'event'
    flag(
      'repeat',
      items.length + ' purchase hits for one ' + id + ' ID',
      'The same ' +
        id +
        ' ID appears ' +
        items.length +
        ' times at one ' +
        h.platform +
        ' destination. ' +
        (sameValue
          ? money(n * h.value, h.currency) + ' appears on the extra hits.'
          : 'Amounts are missing or disagree, so this group contributes no monetary estimate.'),
      'Trace the first hit and each repeat to its trigger. Keep one purchase handler per destination, guard confirmation-page reloads and retest with a fresh order ID.',
      items,
    )
  }
  issues.sort(
    (a, b) => Number(b.kind === 'repeat') - Number(a.kind === 'repeat'),
  )
  return {
    hits,
    successful,
    extra,
    amounts: [...byCurrency].map(([c, n]) => money(n, c)),
    labels,
    issues,
  }
}

// Whitelisted summary. No identifiers, raw requests, script names or URLs.
export function ticket(report, { demo = false, previous = null } = {}) {
  const lines = [
    'Pixel Police | ' + (demo ? 'Simulated checkout' : 'Browser audit'),
    '',
    report.hits.length +
      ' purchase / conversion hits, ' +
      report.successful +
      ' with 2xx responses',
    report.extra +
      ' repeated purchase hits · repeated payload value ' +
      (report.amounts.join(' + ') || (report.extra ? 'unknown' : '0')),
  ]
  if (previous) {
    lines.push(
      'Earlier run had ' +
        previous.extra +
        ' repeats across ' +
        previous.hits.length +
        ' hits.',
    )
    const lost = missingTargets(previous, report)
    if (lost.length)
      lines.push(
        lost.length +
          ' previous destinations no longer have a 2xx hit. Verify that the intended tracking remains active.',
      )
  }
  // Give developers a relative timeline without including customer-specific names.
  const keys = new Map()
  const alias = (kind, key) => {
    if (!key) return '?'
    if (!keys.has(kind)) keys.set(kind, new Map())
    const table = keys.get(kind)
    if (!table.has(key)) table.set(key, table.size + 1)
    return kind + table.get(key)
  }
  if (report.hits.length) {
    lines.push(
      '',
      'Trace (D = destination, O = order, E = event, S = script location)',
    )
    for (const h of report.hits.slice(0, 200)) {
      const t =
        report.hits[0].time && h.time
          ? '+' + (h.time - report.hits[0].time) + 'ms'
          : '?'
      lines.push(
        [
          t,
          h.platform,
          alias('D', h.platform + h.destination),
          h.orderId ? alias('O', h.orderId) : alias('E', h.eventId),
          alias('S', h.source),
          money(h.value, h.currency),
          'HTTP ' + (h.status || '?'),
          report.labels.get(h),
        ].join('  '),
      )
    }
    if (report.hits.length > 200)
      lines.push('Trace limited to the first 200 hits.')
  }
  const seen = new Set()
  for (const i of report.issues) {
    const key = [i.kind, i.platform, i.title, i.detail].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    lines.push('', '[' + i.platform + '] ' + i.title, i.detail, i.fix)
  }
  if (!report.hits.length)
    lines.push(
      'No purchase or conversion captured. Check timing, consent, unsupported endpoints and tag firing.',
    )
  lines.push(
    '',
    'Reproduce with one test order. Record through the confirmation page and its reload. Check each destination separately.',
    'Scope covers visible browser traffic only. Platforms may deduplicate or discard hits. Confirm reported revenue in the destination.',
  )
  return lines.join('\n')
}

export function missingTargets(previous, current) {
  const targets = (r) =>
    new Set(
      r.hits.filter(confirmed).map((h) => h.platform + ' · ' + h.destination),
    )
  const after = targets(current)
  return [...targets(previous)].filter((name) => !after.has(name))
}
