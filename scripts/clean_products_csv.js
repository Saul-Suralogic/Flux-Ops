const fs = require('fs')
const path = require('path')

const src = path.join(process.cwd(), 'products.csv')
const out = path.join(process.cwd(), 'products.cleaned.csv')
const bak = path.join(process.cwd(), 'products.csv.bak_autoclean')

if (!fs.existsSync(src)) {
  console.error('products.csv not found in', process.cwd())
  process.exit(1)
}

const txt = fs.readFileSync(src, 'utf8')

// Split into records by newlines that are NOT inside double quotes
const records = []
let cur = ''
let inQ = false
for (let i = 0; i < txt.length; i++) {
  const ch = txt[i]
  if (ch === '"') {
    // toggle, but handle escaped quotes " by checking next char
    const next = txt[i+1]
    if (next === '"') { // escaped quote ""
      cur += '"'
      i++
      continue
    }
    inQ = !inQ
    cur += '"'
    continue
  }
  if ((ch === '\n' || ch === '\r') && !inQ) {
    // consume possible \r\n pairs
    // if windows CRLF, skip the \r and only push on \n
    if (ch === '\r') continue
    records.push(cur)
    cur = ''
    continue
  }
  // append other characters
  cur += ch
}
if (cur.trim().length) records.push(cur)

if (!records.length) {
  console.error('no records parsed')
  process.exit(1)
}

// header is first record
const header = records[0].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
const expectedCols = header.length

const outRows = [records[0]]
for (let i = 1; i < records.length; i++) {
  const r = records[i]
  const cols = r.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (cols.length === expectedCols) {
    outRows.push(r)
  } else {
    // try to repair by merging this row with next rows until column count matches
    let merged = r
    let j = i+1
    while (j < records.length) {
      merged = merged + '\n' + records[j]
      const testCols = merged.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      if (testCols.length === expectedCols) {
        outRows.push(merged)
        i = j
        break
      }
      j++
    }
    if (j >= records.length) {
      // couldn't repair, skip
      console.warn('skipping invalid record at approx line', i+1)
    }
  }
}

// backup original
try { fs.copyFileSync(src, bak) } catch (e) { /* ignore */ }

fs.writeFileSync(out, outRows.join('\r\n') + '\r\n', 'utf8')
console.log('cleaned products written to', out, 'backup at', bak)
