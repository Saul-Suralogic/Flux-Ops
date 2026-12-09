const fs = require('fs')
const path = require('path')

const prodPath = path.join(process.cwd(), 'products.csv')
const staffPath = path.join(process.cwd(), 'staff.csv')
const outPath = path.join(process.cwd(), 'sales.csv')

if (!fs.existsSync(prodPath) || !fs.existsSync(staffPath)) {
  console.error('products.csv or staff.csv missing')
  process.exit(1)
}

const readCSV = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g,'').split('\n').filter(l=>l.length).map(l=>{
  const parts = []
  let cur = ''
  let inQ = false
  for (let i=0;i<l.length;i++){
    const ch = l[i]
    if (ch==='"') { inQ = !inQ; cur += ch; continue }
    if (ch===',' && !inQ) { parts.push(cur); cur=''; continue }
    cur += ch
  }
  parts.push(cur)
  return parts
})

const prods = readCSV(prodPath)
const prodHeader = prods.shift().map(h => h.replace(/^"|"$/g,'').toLowerCase())
const nameIdx = prodHeader.indexOf('nombre')
const priceIdx = prodHeader.indexOf('precio')
const idIdx = prodHeader.indexOf('id')
const products = prods.map(cols => ({ id: Number(cols[idIdx]||cols[0]||0), nombre: (cols[nameIdx]||'').replace(/^"|"$/g,''), precio: Number(String((cols[priceIdx]||cols[4]||'')).replace(/[^0-9.\-]/g,'')) || 0 }))

const staffLines = readCSV(staffPath)
const staffHeader = staffLines.shift()
const staff = staffLines.map(cols => ({ id: Number(cols[0]), nombre: cols[1].replace(/^"|"$/g,'') }))

const start = new Date('2026-01-01T00:00:00')
const end = new Date('2026-03-31T23:59:59')

let rows = []
let id = 1

const randInt = (a,b) => Math.floor(Math.random()*(b-a+1))+a
const randItem = (arr) => arr[Math.floor(Math.random()*arr.length)]

for (let d = new Date(start); d <= end; d.setDate(d.getDate()+1)) {
  const dow = d.getDay()
  // base sales per day: weekdays 30-60, weekends 60-120
  const base = (dow===0||dow===6) ? randInt(60,120) : randInt(30,60)
  for (let s=0;s<base;s++) {
    const prod = randItem(products)
    const qty = randInt(1,3)
    const staffMember = randItem(staff)
    const hour = randInt(11,22)
    const minute = randInt(0,59)
    const created = new Date(d)
    created.setHours(hour, minute, 0, 0)
    const created_at = created.toISOString().replace('T',' ').split('.')[0]
    const total = +(prod.precio * qty).toFixed(2)
    rows.push([id++, prod.id, prod.nombre, staffMember.id, staffMember.nombre, qty, total, created_at])
  }
}

// write CSV
const header = 'id,product_id,product_nombre,staff_id,staff_nombre,cantidad,total,created_at'
const lines = rows.map(r => r.map(v => (typeof v==='string' && v.includes(',')) ? '"'+v.replace(/"/g,'""')+'"' : v).join(','))
fs.writeFileSync(outPath, [header, ...lines].join('\r\n') + '\r\n', 'utf8')
console.log('Wrote', outPath, 'with', rows.length, 'rows')
