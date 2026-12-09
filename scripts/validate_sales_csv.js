const fs = require('fs')
const path = require('path')

function parseCsvLine(line) {
  const cols = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') { inQ = !inQ; continue }
    if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.length || line.endsWith(',')) cols.push(cur)
  return cols.map(c => c.trim())
}

function parseDateFlexible(v) {
  if (!v) return null
  // try ISO
  const d1 = new Date(v)
  if (!isNaN(d1.getTime())) return d1
  // try dd/mm/yyyy or d/m/yyyy
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  return null
}

function run() {
  const csvPath = process.argv[2] || path.join(process.cwd(), 'sales.csv')
  if (!fs.existsSync(csvPath)) { console.error('CSV not found:', csvPath); process.exit(1) }
  const text = fs.readFileSync(csvPath, 'utf8')
  const lines = text.replace(/\r/g,'').split('\n')
  const totalLines = lines.length
  let lastNonEmptyIndex = -1
  for (let i = 0; i < lines.length; i++) if (lines[i].trim()) lastNonEmptyIndex = i
  const trailingEmpty = totalLines - 1 - lastNonEmptyIndex

  // find header (first non-empty)
  let headerLineIndex = lines.findIndex(l => l.trim())
  if (headerLineIndex === -1) { console.error('Empty CSV'); process.exit(1) }
  const header = parseCsvLine(lines[headerLineIndex]).map(h => h.toLowerCase())

  const stats = {
    totalLines,
    dataLines: 0,
    header,
    trailingEmpty,
    idsSeen: 0,
    uniqueIds: 0,
    duplicateIds: 0,
    nonNumericId: 0,
    missingId: 0,
    nonNumericTotal: 0,
    invalidDates: 0,
    missingStaff: 0,
    samples: { invalidId: [], invalidTotal: [], invalidDate: [], missingStaff: [] }
  }

  const idSet = new Set()
  for (let i = headerLineIndex + 1; i <= lastNonEmptyIndex; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    stats.dataLines++
    const cols = parseCsvLine(line)
    const obj = {}
    for (let j = 0; j < header.length; j++) obj[header[j]] = cols[j] !== undefined ? cols[j] : ''

    const idRaw = (obj.id || obj._id || '').toString().trim()
    if (!idRaw) { stats.missingId++; if (stats.samples.invalidId.length < 5) stats.samples.invalidId.push({ line: i+1, raw: line }); }
    const idNum = Number(idRaw)
    if (idRaw && (isNaN(idNum) || !isFinite(idNum))) { stats.nonNumericId++; if (stats.samples.invalidId.length < 5) stats.samples.invalidId.push({ line: i+1, raw: line }) }
    if (idRaw && !isNaN(idNum) && isFinite(idNum)) {
      stats.idsSeen++
      if (idSet.has(idNum)) { stats.duplicateIds++; if (stats.samples.invalidId.length < 5) stats.samples.invalidId.push({ line: i+1, id: idNum }) }
      else { idSet.add(idNum) }
    }

    const totalRaw = (obj.total || '').toString().trim()
    const totalNum = Number(totalRaw)
    if (totalRaw === '' || isNaN(totalNum) || !isFinite(totalNum)) { stats.nonNumericTotal++; if (stats.samples.invalidTotal.length < 5) stats.samples.invalidTotal.push({ line: i+1, raw: line }) }

    const dateRaw = (obj.created_at || obj.date || '').toString().trim()
    if (dateRaw) {
      const dt = parseDateFlexible(dateRaw)
      if (!dt) { stats.invalidDates++; if (stats.samples.invalidDate.length < 5) stats.samples.invalidDate.push({ line: i+1, raw: dateRaw }) }
    } else { stats.invalidDates++; if (stats.samples.invalidDate.length < 5) stats.samples.invalidDate.push({ line: i+1, raw: dateRaw }) }

    const staffRaw = (obj.staff_id || obj.staff || '').toString().trim()
    if (!staffRaw) { stats.missingStaff++; if (stats.samples.missingStaff.length < 5) stats.samples.missingStaff.push({ line: i+1, raw: line }) }
  }

  stats.uniqueIds = idSet.size

  const reportsDir = path.join(process.cwd(), 'reports')
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir)
  const outPath = path.join(reportsDir, `validate_sales_${Date.now()}.json`)
  fs.writeFileSync(outPath, JSON.stringify(stats, null, 2), 'utf8')
  console.log('Validation report:', outPath)
  console.log('Summary:')
  console.log(' totalLines:', stats.totalLines)
  console.log(' dataLines:', stats.dataLines)
  console.log(' trailingEmptyLines:', stats.trailingEmpty)
  console.log(' idsSeen:', stats.idsSeen, ' uniqueIds:', stats.uniqueIds, ' duplicateIds:', stats.duplicateIds)
  console.log(' missingId:', stats.missingId, ' nonNumericId:', stats.nonNumericId)
  console.log(' nonNumericTotal:', stats.nonNumericTotal)
  console.log(' invalidDates:', stats.invalidDates)
  console.log(' missingStaff:', stats.missingStaff)
  console.log('\nSample problems:', stats.samples)
}

run()
