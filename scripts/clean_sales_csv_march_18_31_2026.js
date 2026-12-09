const fs = require('fs')
const path = require('path')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const userCsvPath = appData ? path.join(appData, 'cafeteria-pos', 'sales.csv') : null
const repoCsvPath = path.join(process.cwd(), 'sales.csv')

function isMarch18to31(s){
  if(!s) return false
  const iso = s.match(/^\s*(\d{4})-(\d{2})-(\d{2})/) 
  if(iso){ const y=Number(iso[1]), m=Number(iso[2]), d=Number(iso[3]); return y===2026 && m===3 && d>=18 && d<=31 }
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) 
  if(m){ const d=Number(m[1]), mo=Number(m[2]), y=Number(m[3]); return y===2026 && mo===3 && d>=18 && d<=31 }
  return false
}

function cleanFile(p){
  if(!fs.existsSync(p)) return {path:p, found:false}
  const text = fs.readFileSync(p,'utf8').replace(/\r/g,'')
  const lines = text.split('\n')
  if(lines.length<=1) return {path:p, found:false}
  const header = lines[0]
  const out = [header]
  let removed = 0
  for(let i=1;i<lines.length;i++){
    const l = lines[i].trim()
    if(!l) continue
    // crude CSV split that handles quoted commas
    const cols = []
    let cur = '', inQ = false
    for(let j=0;j<l.length;j++){
      const ch = l[j]
      if(ch === '"'){ inQ = !inQ; continue }
      if(ch === ',' && !inQ){ cols.push(cur); cur = ''; continue }
      cur += ch
    }
    if(cur.length || l.endsWith(',')) cols.push(cur)
    const created = (cols[7] || '').replace(/^"|"$/g,'').trim()
    if(isMarch18to31(created)) { removed++; continue }
    out.push(lines[i])
  }
  if(removed>0){
    try{ fs.copyFileSync(p, p + '.' + Date.now() + '.bak') }catch(e){}
    fs.writeFileSync(p, out.join('\r\n') + '\r\n', 'utf8')
  }
  return {path:p, removed}
}

const results = []
results.push(cleanFile(repoCsvPath))
if(userCsvPath) results.push(cleanFile(userCsvPath))

for(const r of results){
  if(!r) continue
  if(r.removed) console.log('Cleaned', r.path, 'removed:', r.removed)
  else console.log('No changes for', r.path)
}

console.log('Done')
