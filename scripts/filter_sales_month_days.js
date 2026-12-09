const fs = require('fs')
const path = require('path')

const salesPath = path.join(process.cwd(), 'sales.csv')
if (!fs.existsSync(salesPath)) {
  console.error('sales.csv not found at', salesPath)
  process.exit(2)
}

const maxDaysPerMonth = Number(process.argv[2] || 5)
const maxPerDay = Number(process.argv[3] || 10)

const txt = fs.readFileSync(salesPath, 'utf8')
const lines = txt.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(l => l.length)
if (lines.length <= 1) {
  console.error('No data in sales.csv')
  process.exit(2)
}
const header = lines[0]
const rows = lines.slice(1)

// parse a CSV line respecting quoted fields and commas inside quotes
function parseCsvLine(line) {
  const cols = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      // handle escaped quotes ""
      if (inQ && line[i+1] === '"') { cur += '"'; i++; continue }
      inQ = !inQ
      continue
    }
    if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
    cur += ch
  }
  cols.push(cur)
  return cols.map(c => c.trim())
}

// parse created_at as dd/mm/yyyy or similar; return {day,month,year,keyMonth}
function parseDateStr(s) {
  s = (s || '').trim()
  // try common formats dd/mm/yyyy or d/m/yyyy
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  const year = Number(m[3])
  const keyMonth = String(month).padStart(2,'0') + '-' + year
  const dayKey = String(day).padStart(2,'0')
  return {day, month, year, keyMonth, dayKey}
}

// group rows by month -> day -> list
const byMonth = {}
for (const row of rows) {
  // preserve original row string in groups; parse fields safely
  const cols = parseCsvLine(row)
  const created = cols[cols.length - 1] ? cols[cols.length - 1].trim() : ''
  const parsed = parseDateStr(created)
  const monthKey = parsed ? parsed.keyMonth : 'unknown'
  const dayKey = parsed ? parsed.dayKey : 'unknown'
  byMonth[monthKey] = byMonth[monthKey] || {}
  byMonth[monthKey][dayKey] = byMonth[monthKey][dayKey] || []
  byMonth[monthKey][dayKey].push(row)
}

const selectedRows = []
const perMonthCounts = {}
for (const monthKey of Object.keys(byMonth).sort()) {
  const days = Object.keys(byMonth[monthKey]).sort()
  // pick first maxDaysPerMonth days
  const chosenDays = days.slice(0, maxDaysPerMonth)
  perMonthCounts[monthKey] = {chosenDays: chosenDays.length, kept: 0}
  for (const d of chosenDays) {
    const list = byMonth[monthKey][d]
    const keep = list.slice(0, maxPerDay)
    selectedRows.push(...keep)
    perMonthCounts[monthKey].kept += keep.length
  }
}

// backup original
const bakPath = path.join(process.cwd(), 'sales.csv.bak')
fs.copyFileSync(salesPath, bakPath)

// write filtered files
const outPath = path.join(process.cwd(), 'sales.filtered.csv')
fs.writeFileSync(outPath, [header, ...selectedRows].join('\r\n'))
// overwrite sales.csv
fs.writeFileSync(salesPath, [header, ...selectedRows].join('\r\n'))

console.log('Backup written to', bakPath)
console.log('Filtered written to', outPath)
console.log('sales.csv overwritten')
console.log('Max days per month:', maxDaysPerMonth, 'Max per day:', maxPerDay)
console.log('Per-month kept counts:')
for (const k of Object.keys(perMonthCounts)) {
  console.log(k, perMonthCounts[k])
}
console.log('Total kept rows:', selectedRows.length)
