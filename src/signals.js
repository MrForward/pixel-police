// The only code that reads the HAR. Keep the allowlist narrow: neither the
// request URL, headers, cookies, page data nor response body leave this module.
function endpoint({ hostname, pathname, protocol, username, password, port }) {
  if (!/^https?:$/.test(protocol) || username || password || port) return null
  if (
    /^(?:(?:www|region\d+)\.)?(?:google-analytics\.com|analytics\.google\.com)$/.test(
      hostname,
    ) &&
    /^\/g\/collect\/?$/.test(pathname)
  )
    return { platform: 'GA4' }
  if (
    /^(?:www\.)?facebook\.com$/.test(hostname) &&
    /^\/tr\/?$/.test(pathname)
  ) {
    return { platform: 'Meta' }
  }
  // Skip view-through copies and remarketing. Conversion actions on one
  // account must be distinguished by label, even if they share an order ID.
  if (/^(?:www\.)?(?:googleadservices\.com|google\.com)$/.test(hostname)) {
    const match = pathname.match(
      /^\/(?:pagead\/(?:1p-)?conversion|ccm\/conversion)\/(\d{1,25})\/?$/,
    )
    if (match) return { platform: 'Google Ads', account: match[1] }
  }
  return null
}

function sourceOf(entry) {
  const frame = entry._initiator?.stack?.callFrames?.[0] ?? entry._initiator
  const line = frame?.lineNumber
  if (
    !Number.isInteger(line) ||
    line < 0 ||
    line > 9999999 ||
    typeof frame.url !== 'string'
  )
    return null
  try {
    const { protocol, pathname } = new URL(frame.url)
    const file = pathname.split('/').pop()
    if (
      /^https?:$/.test(protocol) &&
      /^[a-z][\w.-]{0,60}\.m?js$/i.test(file) &&
      !/\d{7}/.test(file)
    ) {
      return file + ':' + (line + 1)
    }
  } catch {
    /* inline scripts and anonymous frames */
  }
  return null
}

function readPairs(pairs) {
  const fields = new URLSearchParams()
  if (Array.isArray(pairs)) {
    for (const pair of pairs) {
      if (typeof pair?.name === 'string' && typeof pair.value === 'string') {
        fields.set(pair.name, pair.value)
      }
    }
  }
  return fields
}

function payloads(request, batch) {
  const body = request.postData
  if (typeof body?.text === 'string' && body.text.trim()) {
    const text = body.text.trim()
    return (
      batch ? text.split(/\r?\n/).filter((line) => line.trim()) : [text]
    ).map((line) => new URLSearchParams(line))
  }
  return [readPairs(body?.params)]
}

function identifier(raw) {
  // Reject likely unexpanded variables, email addresses, URLs and placeholders.
  const id = raw?.trim()
  if (
    !id ||
    !/^[\w#.-][\w#.:-]{0,127}$/.test(id) ||
    /^(?:undefined|null|nan|none|false|true)$/i.test(id)
  ) {
    return null
  }
  return id
}

function eventName(raw) {
  if (!raw || !/^[a-z][a-z0-9 _-]{0,63}$/i.test(raw)) return null
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[ -]+/g, '_')
    .toLowerCase()
}

function amount(raw) {
  const text = raw?.trim()
  if (!text || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))
    return null
  const value = Number(text)
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
    ? value
    : null
}

function currencyCode(raw) {
  const code = raw?.trim()
  return code && /^[a-z]{3}$/i.test(code) ? code.toUpperCase() : null
}

function metaFields(get) {
  // In addition to individual cd[key] fields, some clients send cd as JSON.
  let cd
  const raw = get('cd')
  if (raw && raw.length <= 65536) {
    try {
      cd = JSON.parse(raw)
    } catch {
      /* ignore unrelated custom data */
    }
  }
  const field = (key) => {
    const value = get('cd[' + key + ']') ?? cd?.[key]
    return typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : null
  }
  const destination = get('id')
  if (!destination || !/^\d{1,25}$/.test(destination)) return null
  return {
    destination,
    name: eventName(get('ev')),
    orderId: identifier(
      field('order_id') ??
        field('transaction_id') ??
        field('orderId') ??
        get('order_id', 'transaction_id'),
    ),
    eventId: identifier(get('eid', 'eventID', 'event_id')),
    value: amount(field('value')),
    currency: currencyCode(field('currency')),
  }
}

function eventFields(route, get) {
  if (route.platform === 'Meta') return metaFields(get)
  if (route.platform === 'GA4') {
    const destination = get('tid')
    if (!destination || !/^G-[\w-]{1,40}$/i.test(destination)) return null
    return {
      destination: destination.toUpperCase(),
      name: eventName(get('en')),
      orderId: identifier(
        get('ep.transaction_id', 'epn.transaction_id', 'transaction_id'),
      ),
      eventId: identifier(get('ep.event_id', 'epn.event_id', 'event_id')),
      value: amount(get('epn.value', 'ep.value', 'value')),
      currency: currencyCode(get('cu', 'ep.currency', 'currency')),
    }
  }

  const label = get('label')
  if (!label || !/^[\w-]{1,100}$/.test(label)) return null
  const order = identifier(get('oid', 'order_id', 'transaction_id'))
  return {
    destination: 'AW-' + route.account + '/' + label,
    name: 'conversion',
    // Google generates GG_ IDs when the merchant's transaction ID is absent.
    orderId: order?.startsWith('GG_') ? null : order,
    eventId: identifier(get('event_id')),
    value: amount(get('value')),
    currency: currencyCode(get('currency_code', 'currency')),
  }
}

export function parseEntry(entry) {
  const request = entry?.request
  if (typeof request?.url !== 'string') return []
  if (request.method != null && !/^(?:GET|POST)$/i.test(request.method))
    return []
  let url
  try {
    url = new URL(request.url)
  } catch {
    return []
  }
  const route = endpoint(url)
  if (!route) return []

  const fields = url.search ? url.searchParams : readPairs(request.queryString)
  const time =
    typeof entry.startedDateTime === 'string'
      ? Date.parse(entry.startedDateTime)
      : 0
  const status = entry.response?.status
  const source = sourceOf(entry)
  const events = []
  // Batched GA4 hits share query defaults and supply one event per POST line.
  // Never count a query and its accompanying form data as two separate hits.
  for (const params of payloads(request, route.platform === 'GA4')) {
    const get = (...keys) => {
      for (const key of keys) {
        const value = params.get(key) ?? fields.get(key)
        if (value !== null) return value
      }
      return null
    }
    const data = eventFields(route, get)
    if (!data?.name) continue
    events.push({
      platform: route.platform,
      ...data,
      time: Number.isFinite(time) ? time : 0,
      status:
        Number.isInteger(status) && status >= 100 && status < 600 ? status : 0,
      source,
    })
  }
  return events
}

export function parseHar(har) {
  const entries = har?.log?.entries ?? har?.entries
  if (!Array.isArray(entries))
    throw new Error('Choose a HAR file with a network request log.')
  return entries.flatMap(parseEntry)
}
