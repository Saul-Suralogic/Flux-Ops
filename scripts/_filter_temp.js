const fs = require('fs')
const path = require('path')
const salesPath = path.join(process.cwd(), 'sales.csv')
const outPath = path.join(process.cwd(), 'sales.filtered.csv')
const maxPerDay = Number(process.argv[2] || 10)
if (!fs.existsSync(salesPath)) {
  console.error('sales.csv not found at', salesPath)
  process.exit(2)
}
const txt = fs.readFileSync(salesPath, 'utf8')
const lines = txt.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(l => l.length)
if (lines.length <= 1) {
  console.error('No data in sales.csv')
  process.exit(2)
}
const header = lines[0]
const rows = lines.slice(1)
const counts = {}
const kept = []
for (const row of rows) {
  const cols = row.split(',')
  const created = cols[cols.length - 1] ? cols[cols.length - 1].trim() : ''
  const key = created || ''
  counts[key] = counts[key] || 0
  if (counts[key] < maxPerDay) {
    kept.push(row)
    counts[key]++
  }
}
fs.writeFileSync(outPath, [header, ...kept].join('\r\n'))
console.log('Wrote', outPath)
console.log('Kept rows total:', kept.length)
for (const k of Object.keys(counts).sort()) console.log(k, counts[k])
