import { parseEntry } from './signals.js'
import { audit, ticket, money } from './audit.js'
const $ = (id) => document.getElementById(id)
let recording = false,
  events = [],
  matched = 0,
  report = audit([])
function add(parent, type, text) {
  const el = document.createElement(type)
  if (text != null) el.textContent = text
  parent.append(el)
  return el
}
function render() {
  report = audit(events)
  $('result').replaceChildren()
  $('export').disabled = !matched
  $('help').textContent =
    recording || matched
      ? matched +
        ' tracking events recognized. ' +
        (recording ? 'Listening on the inspected tab.' : 'Capture stopped.')
      : 'Start capture before a test checkout, then return here. Only the inspected tab is monitored. Close DevTools or clear to discard.'
  if (!recording && !matched) return
  const { hits, extra, issues, amounts, labels } = report
  add(
    $('result'),
    'h2',
    hits.length +
      ' purchase / conversion hits · ' +
      extra +
      ' repeats' +
      (amounts.length ? ' · ' + amounts.join(' + ') + ' repeated value' : ''),
  )
  if (!hits.length)
    add(
      $('result'),
      'p',
      'No purchase or conversion visible. Check consent, recording time and destination support.',
    )
  for (const i of issues.slice(0, 10)) {
    const a = add($('result'), 'article')
    add(a, 'b', i.platform + ' · ' + i.title)
    add(a, 'p', i.detail + ' ' + i.fix)
  }
  if (!hits.length) return
  const table = add(add($('result'), 'section'), 'table')
  const head = add(table, 'tr')
  for (const name of [
    'Time',
    'Platform',
    'Destination',
    'Order / event ID',
    'Value',
    'HTTP',
    'Source',
    'Finding',
  ])
    add(head, 'th', name)
  for (const h of hits.slice(-200)) {
    const row = add(table, 'tr')
    row.className = labels.get(h).toLowerCase()
    for (const text of [
      new Date(h.time).toISOString().slice(11, 23),
      h.platform,
      h.destination,
      h.orderId || h.eventId || '—',
      money(h.value, h.currency),
      h.status || '?',
      h.source || '—',
      labels.get(h),
    ])
      add(row, 'td', text)
  }
  if (hits.length > 200 || issues.length > 10)
    add(
      $('result'),
      'p',
      'Showing up to 10 issues and the latest 200 purchase / conversion hits.',
    )
}
function onEntry(entry) {
  if (!recording) return
  const found = parseEntry(entry)
  if (!found.length) return
  matched += found.length
  events.push(
    ...found.filter((e) => ['purchase', 'conversion'].includes(e.name)),
  )
  if (events.length >= 5000) stop('Capture limit reached')
  render()
}
function stop(label = 'Stopped') {
  recording = false
  chrome.devtools.network.onRequestFinished.removeListener(onEntry)
  $('start').textContent = 'Start capture'
  $('state').textContent = label
}
function clear() {
  events = []
  matched = 0
  render()
}
$('start').onclick = () => {
  if (recording) {
    stop()
    render()
    return
  }
  clear()
  recording = true
  chrome.devtools.network.onRequestFinished.addListener(onEntry)
  $('start').textContent = 'Stop capture'
  $('state').textContent = 'Recording'
  render()
}
$('clear').onclick = () => {
  stop('Ready')
  clear()
}
$('export').onclick = () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([ticket(report)], { type: 'text/plain' }),
  )
  link.download = 'pixel-police-report.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
