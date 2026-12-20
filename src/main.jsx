import React, { useState, useEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ShieldStar,
  GoogleChromeLogo,
  GithubLogo,
  ArrowUpRight,
  ArrowRight,
  ArrowCounterClockwise,
  Pulse,
  ShoppingBag,
  FileArrowUp,
  DownloadSimple,
  Play,
  CaretRight,
  CaretDown,
  LockSimple,
  Flask,
  Copy,
  Info,
  X,
  Warning,
  WarningCircle,
  CheckCircle,
  FileText,
  MetaLogo,
  GoogleLogo,
  MagnifyingGlass,
  ArrowsLeftRight,
  CircleNotch,
} from '@phosphor-icons/react'
import { audit, ticket, money, missingTargets } from './audit.js'
import { parseHar } from './signals.js'
import './style.css'
const repo = 'https://github.com/MrForward/pixel-police'
const rawRecordings = import.meta.glob(
  '../recordings/{duplicate,clean,channels,missing,failed,conflict}.har',
  { query: '?raw', eager: true, import: 'default' },
)
const demo = Object.fromEntries(
  Object.entries(rawRecordings).map(([path, text]) => [
    path.split('/').at(-1).slice(0, -4),
    parseHar(JSON.parse(text)),
  ]),
)
const scenarios = {
  duplicate: 'Duplicate purchase tags',
  channels: 'One sale across platforms',
  missing: 'Missing transaction ID',
  failed: 'Failed hit and retry',
  conflict: 'Conflicting order values',
  clean: 'Clean checkout',
}
const reportFor = (events) => ({ ...audit(events), total: events.length })
const last = (n, s) => n + ' ' + s + (n === 1 ? '' : 's')
const download = (name, text) => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([text], { type: 'text/plain;charset=utf-8' }),
  )
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
function Modal({ title, close, children, wide = false }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      className={wide ? 'wide' : ''}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inner">
        <div className="line">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Instructions({ close, extension }) {
  return (
    <Modal
      title={extension ? 'Get the Chrome extension' : 'How Pixel Police works'}
      close={close}
      wide={extension}
    >
      {extension ? (
        <>
          <p>
            Watch a test checkout in DevTools. The unpacked extension works
            locally and needs no account or site permissions.
          </p>
          <img
            className="guide"
            src="./devtools.png"
            alt="DevTools recording of a test checkout with two repeated hits"
          />
          <ol>
            <li>Download the ZIP and unzip it.</li>
            <li>
              Open <code>chrome://extensions</code>, turn on Developer mode,
              then choose <b>Load unpacked</b> and select the unzipped folder.
            </li>
            <li>
              Open your test store and its DevTools. Select <b>Pixel Police</b>{' '}
              under the overflow menu if needed. Click <b>Start capture</b>,
              place one test order, then stop capture.
            </li>
          </ol>
          <p>
            Use a store you’re authorized to test. The panel reads requests from
            the inspected tab while capture is active. Closing DevTools discards
            the session.
          </p>
          <div className="actions">
            <a className="btn primary" href="./pixel-police.zip" download>
              <DownloadSimple />
              Download ZIP
            </a>
            <a
              href={repo + '/tree/main/extension'}
              target="_blank"
              rel="noreferrer"
            >
              Review source <ArrowUpRight />
            </a>
          </div>
        </>
      ) : (
        <>
          <h3>Follow one order</h3>
          <p>
            The lab replays six Chromium recordings from an isolated test shop.
            In the broken checkout, three JavaScript files fired purchase tags
            for the same order. All responses were intercepted locally. The
            fixed recording leaves only the checkout handler.
          </p>
          <h3>Test your own checkout</h3>
          <p>
            Use the extension or import a HAR file from Chrome’s Network tab.
            The audit reads known GA4, Meta Pixel and labeled Google Ads web
            requests. First-party proxies, blocked tags, server-side events and
            in-app traffic may be invisible.
          </p>
          <h3>Understand the number</h3>
          <p>
            A repeat needs the same platform, destination, event name and order
            ID, or event ID if no order ID exists. Only HTTP 2xx hits qualify.
            If the group agrees on value and currency, we sum the extra
            payloads. Different currencies stay separate.
          </p>
          <p>
            Google Ads may send multiple transport requests. We flag those for
            review separately. Platforms may deduplicate hits. Verify reported
            revenue in the destination.
          </p>
          <h3>Keep recordings private</h3>
          <p>
            HAR files may contain credentials or personal data. The page reads
            your file in memory and sends none of it to a server. Downloaded
            reports omit raw URLs, identifiers, scripts and headers. They still
            include financial amounts.
          </p>
          <a href={repo + '/blob/main/CI.md'} target="_blank" rel="noreferrer">
            Run the check in CI <ArrowUpRight />
          </a>
        </>
      )}
    </Modal>
  )
}
function EventDetails({ hit, report, close }) {
  const same = report.issues.filter((i) => i.items.includes(hit))
  return (
    <Modal title={hit.platform + ' · ' + hit.name} close={close}>
      <dl>
        {[
          ['Destination', hit.destination],
          ['Order ID', hit.orderId],
          ['Event ID', hit.eventId],
          ['Amount', money(hit.value, hit.currency)],
          ['Currency', hit.currency],
          ['HTTP response', hit.status || 'Unknown'],
          ['Initiator', hit.source],
          ['Recorded at', hit.time ? new Date(hit.time).toISOString() : null],
        ].map(([l, v]) => (
          <div className="line" key={l}>
            <dt>{l}</dt>
            <dd>{v || 'Not visible'}</dd>
          </div>
        ))}
      </dl>
      {same.map((i) => (
        <section key={i.kind}>
          <h3>{i.title}</h3>
          <p>{i.detail}</p>
          <p>{i.fix}</p>
        </section>
      ))}
      {!same.length && (
        <p>
          No repeated ID detected at this destination. Check your platform to
          confirm attribution.
        </p>
      )}
    </Modal>
  )
}
function ReportDialog({ report, previous, close, lab }) {
  const text = ticket(report, { demo: lab, previous })
  const [copied, setCopied] = useState('Copy report')
  const ref = useRef()
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Copied')
    } catch {
      ref.current.select()
      setCopied('Text selected')
    }
  }
  return (
    <Modal title="Developer report" close={close}>
      <p>
        Includes amounts and next steps. Omits customer IDs, order IDs, URLs,
        headers and script names.
      </p>
      <textarea ref={ref} readOnly value={text} aria-label="Report text" />
      <div className="actions">
        <button className="primary" onClick={copy}>
          <Copy />
          {copied}
        </button>
        <button onClick={() => download('pixel-police-report.txt', text)}>
          <DownloadSimple />
          Save .txt
        </button>
      </div>
    </Modal>
  )
}
function Source({ hit }) {
  const ga = hit.platform === 'GA4'
  return (
    <span className="source">
      {ga ? (
        <span className="ga" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : hit.platform === 'Meta' ? (
        <MetaLogo color="#519aff" weight="bold" />
      ) : (
        <GoogleLogo color="#8ccaff" weight="bold" />
      )}
      {hit.platform}
    </span>
  )
}
function HitRow({ hit, report, onInspect, index }) {
  const status = report.labels.get(hit)
  const relative =
    hit.time && report.hits[0]?.time ? hit.time - report.hits[0].time : null
  return (
    <button className="hit" onClick={() => onInspect(hit)}>
      <span className="stamp">
        {relative == null
          ? '–'
          : relative < 1000
            ? '+' + relative + 'ms'
            : '+' + (relative / 1000).toFixed(1) + 's'}
      </span>
      <Source hit={hit} />
      <span className="event">
        {hit.name}
        <small>{hit.source || hit.destination}</small>
      </span>
      <b>{hit.value == null ? '–' : money(hit.value, hit.currency)}</b>
      <span
        className={
          'mark ' +
          (status === 'Repeat'
            ? 'bad'
            : status === 'First hit' || status === 'Observed'
              ? 'ok'
              : 'warn')
        }
      >
        {status}
      </span>
      <CaretRight />
    </button>
  )
}
function Monitor({
  report,
  previous,
  lab,
  running,
  step,
  onFix,
  reset,
  didFix,
  open,
}) {
  const [limit, setLimit] = useState(6)
  const { hits, extra, issues, amounts } = report
  const hasRepeat = extra > 0
  const clean =
    !issues.length &&
    hits.length &&
    (!previous || !missingTargets(previous, report).length)
  const review = issues[0]
  const inspected = running ? hits.slice(0, step) : hits.slice(0, limit)
  let title = hasRepeat
    ? last(extra, 'repeat') + ' detected'
    : !hits.length
      ? 'No purchase hits found'
      : review
        ? review.title
        : 'No repeats detected'
  let detail = hasRepeat
    ? (amounts.length
        ? amounts.join(' + ') + ' in repeated value'
        : 'Inconsistent or missing amounts') +
      (issues.some(
        (i) =>
          i.kind === 'repeat' &&
          i.items.some(
            (h) =>
              !h.currency ||
              h.value == null ||
              h.value !== i.items[0].value ||
              h.currency !== i.items[0].currency,
          ),
      )
        ? ' · estimate incomplete'
        : '') +
      (lab ? ' · Order PP-1042' : '')
    : !hits.length
      ? 'Check the recording window, consent settings and supported endpoints.'
      : review
        ? review.detail
        : lab && hits.length > 1
          ? 'Each destination received a single hit.'
          : lab
            ? 'One purchase hit for order PP-1042.'
            : 'No identical purchase IDs at the same destination.'
  if (didFix && !running) {
    title = 'Fixed in the test shop'
    detail =
      previous.hits.length +
      ' hits → 1 hit · ' +
      (previous.amounts.length
        ? previous.amounts.join(' + ') + ' → $0 repeated value'
        : 'Only the checkout handler remains')
  }
  if (
    !lab &&
    previous &&
    missingTargets(previous, report).length &&
    !hasRepeat
  ) {
    title = 'A destination dropped out'
    detail = 'Check that the retest still sends each intended event.'
  }
  return (
    <section className="monitor box">
      <div className="line boxhead">
        <h2>
          <Pulse />
          Event monitor
        </h2>
        <span className={'status ' + (running ? 'active' : '')}>
          <i />
          {running ? 'Replaying' : lab ? 'Replay complete' : 'Audit complete'}
        </span>
      </div>
      <div className="hitlist">
        {inspected.map((h, i) => (
          <HitRow
            key={i}
            hit={h}
            index={i}
            report={report}
            onInspect={(hit) => open({ hit })}
          />
        ))}
        {running &&
          Array.from({ length: hits.length - inspected.length }, (_, i) => (
            <div className="wait" key={i}>
              Listening for purchase events…
            </div>
          ))}
        {!hits.length && (
          <div className="nohits">
            <MagnifyingGlass />
            {report.total
              ? last(report.total, 'supported tracking event') +
                ' found, none for a purchase or labeled conversion.'
              : 'No supported events found in this recording.'}
          </div>
        )}
        {!running && hits.length > limit && (
          <button className="plain more" onClick={() => setLimit(limit + 50)}>
            Show more · {hits.length - limit} remaining
          </button>
        )}
      </div>
      <div className="outcome" aria-live="polite">
        {running ? (
          <div className="verdict busy">
            <CircleNotch />
            Checking transaction IDs…
          </div>
        ) : (
          <div
            className={
              'verdict ' + (clean ? 'good' : hasRepeat ? 'danger' : 'caution')
            }
          >
            {clean ? (
              <CheckCircle weight="fill" />
            ) : hasRepeat ? (
              <Warning weight="fill" />
            ) : (
              <WarningCircle weight="fill" />
            )}
            <div>
              <b>{title}</b>
              <p>{detail}</p>
            </div>
            {lab && hasRepeat && !didFix && (
              <button className="fix" onClick={onFix}>
                Test fix <ArrowRight />
              </button>
            )}
            {lab && didFix && (
              <button className="fix" onClick={reset}>
                Reset <ArrowCounterClockwise />
              </button>
            )}
          </div>
        )}
      </div>
      {!lab && previous && <Comparison previous={previous} report={report} />}
      <div className="line monfooter">
        <small>
          {lab
            ? 'Recorded test traffic'
            : last(hits.length, 'purchase / conversion hit') +
              ' · ' +
              report.successful +
              ' HTTP 2xx'}
        </small>
        <button
          className="plain"
          disabled={running}
          onClick={() => open('report')}
        >
          <FileText />
          View report
        </button>
      </div>
    </section>
  )
}
function Comparison({ previous, report }) {
  const rows = [
    ['Purchase / conversion hits', previous.hits.length, report.hits.length],
    ['Repeats', previous.extra, report.extra],
    [
      'Repeated value',
      ...[previous, report].map(
        (r) => r.amounts.join(' + ') || (r.extra ? 'Unknown' : '0'),
      ),
    ],
  ]
  const lost = missingTargets(previous, report)
  return (
    <div className="compare">
      <div>
        <b>Retest</b>
        <b>Before</b>
        <b>After</b>
      </div>
      {rows.map(([k, b, a]) => (
        <div key={k}>
          <span>{k}</span>
          <strong>{b}</strong>
          <strong>{a}</strong>
        </div>
      ))}
      {lost.length > 0 && (
        <p className="error">
          No 2xx hit in the new file for {lost.join(', ')}. Check that tracking
          still fires.
        </p>
      )}
    </div>
  )
}
function Lab({ scenario, change, replay, running, didFix, reset }) {
  return (
    <section className="box checkout">
      <div className="line boxhead">
        <h2>
          <ShoppingBag />
          Test checkout
        </h2>
        <span className="tag">Demo</span>
      </div>
      <div className="cart">
        <div className="product">
          <img src="./runner.webp" alt="Blue pixel art sneaker" />
        </div>
        <div>
          <b>Night Runner</b>
          <small>Electric blue · Qty 1</small>
        </div>
        <strong>$129</strong>
      </div>
      <div className="controls">
        <label htmlFor="scenario">Tracking setup</label>
        <div className="select">
          <select
            disabled={running}
            id="scenario"
            value={didFix ? 'clean' : scenario}
            onChange={(e) => change(e.target.value)}
          >
            {Object.entries(scenarios).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <CaretDown />
        </div>
        <button className="primary full" disabled={running} onClick={replay}>
          {running ? (
            <>
              <CircleNotch className="spin" />
              Replaying…
            </>
          ) : (
            <>
              <Play weight="fill" />
              Replay checkout
            </>
          )}
        </button>
      </div>
    </section>
  )
}
function ImportBox({ start, report, clear, help, error, progress }) {
  const [hover, setHover] = useState(false)
  return (
    <section className="box import">
      <div className="line boxhead">
        <h2>
          <FileArrowUp />
          {report ? 'Your recording' : 'Audit a HAR file'}
        </h2>
        {report && (
          <button className="plain" onClick={clear}>
            Clear
          </button>
        )}
      </div>
      <div className="controls">
        {!report ? (
          <>
            <button
              className={'zone ' + (hover ? 'over' : '')}
              onClick={() => start(false)}
              onDragOver={(e) => {
                e.preventDefault()
                setHover(true)
              }}
              onDragLeave={() => setHover(false)}
              onDrop={(e) => {
                e.preventDefault()
                setHover(false)
                start(false, e.dataTransfer.files[0])
              }}
            >
              <FileArrowUp />
              <b>{progress ? 'Reading…' : 'Choose or drop a .har file'}</b>
              <small>Up to 50 MB · Browser only</small>
            </button>
            <p>Use a test order. Keep your HAR private, even when sanitized.</p>
            <a download="duplicate.har" href="./traces/duplicate.har">
              <DownloadSimple />
              Try the sample recording
            </a>
          </>
        ) : (
          <>
            <p>
              Check the source script and destination on each hit. After a
              change, record the same checkout again and compare.
            </p>
            <button
              className="primary full"
              disabled={progress}
              onClick={() => start(true)}
            >
              <ArrowsLeftRight />
              Compare a retest
            </button>
            <button
              className="full"
              disabled={progress}
              onClick={() => start(false)}
            >
              Open another file
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}
function HelpBox() {
  return (
    <section className="box guidebox">
      <h2>Record a checkout in Chrome</h2>
      <ol>
        <li>
          On your test store, open DevTools and choose <b>Network</b>. Turn on{' '}
          <b>Preserve log</b>, then clear the current requests.
        </li>
        <li>
          Complete one test checkout. Wait for the confirmation page and
          tracking requests to finish.
        </li>
        <li>
          Use <b>Export HAR (sanitized)</b> in the Network toolbar. Open that
          file here to inspect purchase hits.
        </li>
      </ol>
      <p>
        <LockSimple />
        Your recording stays in this tab.
      </p>
    </section>
  )
}
function Findings({ report }) {
  const [count, setCount] = useState(6)
  if (!report.issues.length) return null
  return (
    <section className="box findings">
      <h2>{last(report.issues.length, 'finding')}</h2>
      {report.issues.slice(0, count).map((i, j) => (
        <details key={j} open={j === 0}>
          <summary>
            {i.platform} · {i.title}
          </summary>
          <p>{i.detail}</p>
          <p>{i.fix}</p>
        </details>
      ))}
      {report.issues.length > count && (
        <button className="plain" onClick={() => setCount(count + 20)}>
          Show more findings
        </button>
      )}
    </section>
  )
}
function App() {
  const [tab, setTab] = useState(location.hash === '#audit' ? 'audit' : 'lab')
  const [scenario, setScenario] = useState('duplicate')
  const [didFix, setFix] = useState(false)
  const [step, setStep] = useState(null)
  const [modal, open] = useState('')
  const [error, setError] = useState('')
  const [fileReport, setFileReport] = useState(null)
  const [previous, setPrevious] = useState(null)
  const [progress, setProgress] = useState(false)
  const timers = useRef([]),
    file = useRef(),
    compare = useRef(false),
    area = useRef()
  const lab = tab === 'lab'
  const scenarioKey = didFix ? 'clean' : scenario
  const demoReport = useMemo(() => reportFor(demo[scenarioKey]), [scenarioKey])
  const report = lab ? demoReport : fileReport
  const before = lab ? (didFix ? reportFor(demo[scenario]) : null) : previous
  const stop = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setStep(null)
  }
  useEffect(() => {
    function route() {
      stop()
      setTab(location.hash === '#audit' ? 'audit' : 'lab')
    }
    window.addEventListener('hashchange', route)
    return () => {
      timers.current.forEach(clearTimeout)
      window.removeEventListener('hashchange', route)
    }
  }, [])
  function play(key, fix = false) {
    stop()
    setScenario(key)
    setFix(fix)
    const n = demo[fix ? 'clean' : key].length
    if (innerWidth <= 650)
      requestAnimationFrame(() =>
        document
          .querySelector('.monitor')
          ?.scrollIntoView({
            block: 'nearest',
            behavior: matchMedia('(prefers-reduced-motion:reduce)').matches
              ? 'instant'
              : 'smooth',
          }),
      )
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 50
      : 420
    setStep(0)
    for (let i = 1; i <= n; i++)
      timers.current.push(setTimeout(() => setStep(i), delay * i))
    timers.current.push(setTimeout(() => setStep(null), delay * (n + 1)))
  }
  function switchTab(t) {
    stop()
    setTab(t)
    history.replaceState(null, '', '#' + t)
  }
  async function read(f, isCompare) {
    if (!f) return
    setError('')
    setProgress(true)
    try {
      if (f.size > 50 * 1024 * 1024)
        throw Error(
          'Choose a file under 50 MB. Capture only the checkout and export without response content.',
        )
      let obj
      try {
        obj = JSON.parse((await f.text()).replace(/^\uFEFF/, ''))
      } catch {
        throw Error(
          'That file isn’t readable HAR JSON. Export a Network recording as .har and try again.',
        )
      }
      const incoming = reportFor(parseHar(obj))
      setPrevious(isCompare ? fileReport : null)
      setFileReport(incoming)
    } catch (err) {
      setError(err.message)
    } finally {
      setProgress(false)
    }
  }
  function start(again, f) {
    if (f) read(f, again)
    else {
      compare.current = again
      file.current.click()
    }
  }
  function clear() {
    setFileReport(null)
    setError('')
    setPrevious(null)
  }
  const close = () => open('')
  return (
    <>
      <header>
        <nav className="wrap line">
          <a href="./" className="brand">
            <ShieldStar weight="fill" />
            Pixel Police
          </a>
          <div className="navtools">
            <button className="plain how" onClick={() => open('guide')}>
              How it works
            </button>
            <a
              className="git"
              aria-label="GitHub"
              href={repo}
              target="_blank"
              rel="noreferrer"
            >
              <GithubLogo weight="fill" />
            </a>
            <button className="chrome" onClick={() => open('extension')}>
              <GoogleChromeLogo weight="bold" />
              <span>
                Get <span>Chrome </span>extension
              </span>
            </button>
          </div>
        </nav>
      </header>
      <main className="wrap">
        <section className="hero">
          <div>
            <h1>
              One sale.
              <br />
              <em>Three purchases?</em>
            </h1>
            <p>
              Catch duplicate purchase events and inspect tracking across GA4,
              Meta Pixel and Google Ads.
            </p>
          </div>
          <img
            className="cruiser"
            src="./cruiser.webp"
            alt="Pixel art patrol car racing through a city at night"
            fetchPriority="high"
          />
        </section>
        <div className="line tabs" ref={area}>
          <div className="tabgroup">
            <button aria-pressed={lab} onClick={() => switchTab('lab')}>
              <Flask />
              Checkout lab
            </button>
            <button aria-pressed={!lab} onClick={() => switchTab('audit')}>
              <FileArrowUp />
              Audit my HAR
            </button>
          </div>
          <button
            aria-label="Local processing information"
            className="plain privacy"
            onClick={() => open('guide')}
          >
            <LockSimple />
            Runs locally
          </button>
        </div>
        <input
          type="file"
          hidden
          accept=".har,.json,application/json"
          ref={file}
          onChange={(e) => {
            read(e.target.files[0], compare.current)
            e.target.value = ''
          }}
        />
        <div className="workspace">
          {lab ? (
            <Lab
              {...{
                scenario,
                didFix,
                running: step !== null,
                change: play,
                replay: () => play(scenario, didFix),
              }}
            />
          ) : (
            <ImportBox {...{ start, report, clear, error, progress }} />
          )}
          {report ? (
            <Monitor
              key={
                lab ? scenarioKey : fileReport?.total + '-' + Boolean(previous)
              }
              {...{
                report,
                previous: before,
                lab,
                running: step !== null,
                step,
                onFix: () => play(scenario, true),
                reset: () => play(scenario),
                didFix: lab && didFix,
                open,
              }}
            />
          ) : (
            <HelpBox />
          )}
        </div>
        {!lab && report && <Findings report={report} />}
        <div className="under">
          <Info />
          <span>
            {lab ? 'Isolated browser replay. ' : ''}Repeated value measures
            extra event payloads. Platforms may deduplicate them.{' '}
            <button className="plain" onClick={() => open('guide')}>
              How it works
            </button>
          </span>
        </div>
        {lab && (
          <div className="next box">
            <div>
              <h2>Check your store</h2>
              <p>
                Inspect one test order without sending us your checkout data.
              </p>
            </div>
            <button
              onClick={() => {
                switchTab('audit')
                area.current.scrollIntoView()
              }}
            >
              Open a HAR file <ArrowRight />
            </button>
          </div>
        )}
      </main>
      <footer className="wrap line">
        <span>Pixel Police</span>
        <div className="actions">
          <button className="plain" onClick={() => open('guide')}>
            Method & privacy
          </button>
          <a target="_blank" rel="noreferrer" href={repo + '/blob/main/CI.md'}>
            CI check <ArrowUpRight />
          </a>
          <a href={repo} target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight />
          </a>
        </div>
      </footer>
      {modal === 'guide' && <Instructions close={close} />}
      {modal === 'extension' && <Instructions close={close} extension />}
      {modal === 'report' && (
        <ReportDialog {...{ report, lab, previous: before, close }} />
      )}
      {modal?.hit && (
        <EventDetails hit={modal.hit} report={report} close={close} />
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
