const fs = require('fs')
const path = require('path')
const admin = require('firebase-admin')

function initFirebase() {
  try {
    const sa = process.env.FIREBASE_SERVICE_ACCOUNT
    if (sa) {
      const parsed = JSON.parse(sa)
      admin.initializeApp({ credential: admin.credential.cert(parsed) })
      return
    }
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp()
      return
    }
    console.error('No Firebase credential found. Set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS')
    process.exit(1)
  } catch (e) {
    console.error('Error initializing Firebase:', e && e.message)
    process.exit(1)
  }
}

function parseCsvText(text) {
  const lines = text.replace(/\r/g,'').split('\n').filter(l => l.trim().length)
  const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  const rows = lines.slice(1)
  const parsed = []
  for (const row of rows) {
    const cols = []
    let cur = '', inQ = false
    for (let i = 0; i < row.length; i++) {
      const ch = row[i]
      if (ch === '"') { inQ = !inQ; continue }
      if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
      cur += ch
    }
    if (cur.length || row.endsWith(',')) cols.push(cur)
    const obj = {}
    for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
    parsed.push({ raw: row, obj, header })
  }
  return { header, parsed }
}

function canonicalize(obj) {
  const canonical = {}
  for (const k of Object.keys(obj)) canonical[k.toLowerCase().replace(/\s+/g,'').replace(/\W+/g,'')] = obj[k]
  return canonical
}

function toIso(d) {
  if (!d) return null
  try { const dt = new Date(d); if (isNaN(dt.getTime())) return null; return dt.toISOString() } catch (e) { return null }
}

async function run() {
  const argv = require('minimist')(process.argv.slice(2))
  const csvPath = argv['csv-path'] || argv._[0] || path.join(process.cwd(), 'sales.csv')
  const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'

  if (!fs.existsSync(csvPath)) {
    console.error('CSV not found:', csvPath)
    process.exit(1)
  }

  initFirebase()
  const firestore = admin.firestore()

  const text = fs.readFileSync(csvPath, 'utf8')
  const { parsed } = parseCsvText(text)
  console.log('Parsed local rows:', parsed.length)

  // build local rows info
  const localRows = parsed.map(p => {
    const canonical = canonicalize(p.obj)
    const id = canonical.id || canonical._id || canonical.rowid || null
    const payload = {}
    payload.id = id ? String(Number(id)) : null
    payload.product_id = canonical.product_id ? String(Number(canonical.product_id)) : (canonical.product ? String(Number(canonical.product)) : null)
    payload.staff_id = canonical.staff_id ? String(Number(canonical.staff_id)) : null
    payload.total = canonical.total ? String(Number(canonical.total)) : null
    payload.created_at = toIso(canonical.created_at || canonical.date || canonical.createdat || '')
    payload._raw = p.obj
    payload._row = p.raw
    payload._lineIndex = parsed.indexOf(p)
    // composite key for fuzzy matching
    payload._key = [payload.product_id||'', payload.staff_id||'', payload.total||'', payload.created_at||''].join('|')
    return payload
  })

  // fetch remote docs for business
  const colRef = firestore.collection(`businesses/${businessId}/sales`)
  const snap = await colRef.get()
  console.log('Remote docs fetched:', snap.size)

  const remoteById = new Map()
  const remoteByKey = new Map()
  snap.forEach(doc => {
    const d = doc.data() || {}
    const docId = doc.id
    remoteById.set(docId, { id: docId, data: d })
    const key = [d.product_id ? String(d.product_id) : '', d.staff_id ? String(d.staff_id) : '', d.total ? String(d.total) : '', (d.created_at && d.created_at.toDate) ? d.created_at.toDate().toISOString() : (d.created_at || '')].join('|')
    if (!remoteByKey.has(key)) remoteByKey.set(key, [])
    remoteByKey.get(key).push({ id: docId, data: d })
  })

  const report = { businessId, summary: {}, matchesById: [], matchesByKey: [], localOnly: [], remoteOnly: [] }

  // match local rows
  for (const lr of localRows) {
    if (lr.id && remoteById.has(lr.id)) {
      report.matchesById.push({ local: lr, remote: remoteById.get(lr.id) })
      continue
    }
    if (remoteByKey.has(lr._key)) {
      report.matchesByKey.push({ local: lr, remote: remoteByKey.get(lr._key) })
      continue
    }
    report.localOnly.push(lr)
  }

  // remote only: those remote docs that weren't matched by id or key
  const matchedRemoteIds = new Set()
  report.matchesById.forEach(m => matchedRemoteIds.add(m.remote.id))
  report.matchesByKey.forEach(marr => marr.remote.forEach(r => matchedRemoteIds.add(r.id)))
  for (const [docId, info] of remoteById.entries()) {
    if (!matchedRemoteIds.has(docId)) report.remoteOnly.push({ id: docId, data: info.data })
  }

  report.summary.totalLocal = localRows.length
  report.summary.totalRemote = snap.size
  report.summary.matchedById = report.matchesById.length
  report.summary.matchedByKey = report.matchesByKey.length
  report.summary.localOnly = report.localOnly.length
  report.summary.remoteOnly = report.remoteOnly.length

  // ensure reports dir
  const reportsDir = path.join(process.cwd(), 'reports')
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir)
  const outPath = path.join(reportsDir, `reconcile_sales_${Date.now()}.json`)
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8')
  console.log('Report written to', outPath)
  console.log('Summary:', report.summary)
  process.exit(0)
}

run().catch(e => { console.error('Error:', e && e.message); process.exit(1) })
