const fs = require('fs');
const path = require('path');

const inventoryPath = path.join(process.cwd(), 'inventory.csv');
const recipesPath = path.join(process.cwd(), 'recipes.csv');
if (!fs.existsSync(inventoryPath) || !fs.existsSync(recipesPath)) {
  console.error('inventory.csv or recipes.csv not found in cwd');
  process.exit(1);
}

const readCSV = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g,'').split('\n').filter(l=>l.length).map(l=>l.split(','));

const norm = (s) => {
  if (!s && s !== 0) return '';
  return String(s).trim().normalize('NFC').replace(/\uFFFD/g,'').replace(/^"|"$/g,'').replace(/\s+/g,' ');
}

const stripAcc = (s) => {
  if (!s && s !== 0) return '';
  return String(s).normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/^"|"$/g,'').toLowerCase().replace(/[^a-z0-9\s]/g,'').replace(/\s+/g,' ').trim();
}

// load inventory
const invLines = readCSV(inventoryPath);
const invHeader = invLines[0];
const invRows = invLines.slice(1).map(cols => {
  return {
    id: Number(cols[0]),
    nombre: norm(cols[1]),
    unidad: norm(cols[2]),
    stock_actual: Number(cols[3]) || 0,
    stock_minimo: Number(cols[4]) || 0,
    stock_maximo: Number(cols[5]) || 0,
    caducidad: norm(cols[6] || '')
  }
});

// dedupe inventory by normalized name (keep first with meaningful data)
const groups = {};
for (const r of invRows) {
  const k = stripAcc(r.nombre);
  if (!groups[k]) groups[k] = [];
  groups[k].push(r);
}
const deduped = [];
for (const k of Object.keys(groups)) {
  const items = groups[k];
  // prefer item with non-zero stock_actual, else with unidad
  items.sort((a,b) => {
    const score = (x) => ((x.stock_actual||0)>0?2:0) + (x.unidad?1:0);
    return score(b) - score(a);
  });
  const keeper = items[0];
  // if others exist, log and merge minimal info
  for (let i=1;i<items.length;i++) {
    const it = items[i];
    if ((!keeper.unidad || keeper.unidad==='') && it.unidad) keeper.unidad = it.unidad;
    if ((!keeper.caducidad || keeper.caducidad==='') && it.caducidad) keeper.caducidad = it.caducidad;
  }
  deduped.push(keeper);
}
const invMap = {};
for (const r of deduped) invMap[stripAcc(r.nombre)] = r;
let maxId = deduped.reduce((m,r)=>Math.max(m, r.id||0), 0);
// replace invRows with deduped
invRows.length = 0;
for (const r of deduped) invRows.push(r);

// read recipes and add missing ingredients
const recLines = readCSV(recipesPath);
const recHeader = recLines[0];
const recRows = recLines.slice(1).map(cols => {
  // recipe format: id,product_id,product,ingredient_id,ingredient,unidad,cantidad_usada
  return {
    ingredient_id: Number(cols[3]) || null,
    ingredient: norm(cols[4]),
    unidad: norm(cols[5])
  }
});

for (const r of recRows) {
  const n = stripAcc(r.ingredient);
  if (!n) continue;
  if (!invMap[n]) {
    maxId++;
    const newRow = {
      id: maxId,
      nombre: r.ingredient.replace(/^"|"$/g,'').trim(),
      unidad: r.unidad || '',
      stock_actual: 0,
      stock_minimo: 0,
      stock_maximo: 0,
      caducidad: ''
    };
    invRows.push(newRow);
    invMap[n] = newRow;
    console.log('Añadido ingrediente:', newRow.nombre, 'id=', newRow.id);
  } else {
    if ((!invMap[n].unidad || invMap[n].unidad === '') && r.unidad) invMap[n].unidad = r.unidad;
  }
}

// normalize names: trim and fix common encoding issues
for (const r of invRows) r.nombre = norm(r.nombre);

// sort by id
invRows.sort((a,b)=>a.id - b.id);

// write back
const out = [invHeader.join(',')].concat(invRows.map(r => [r.id, r.nombre, r.unidad, r.stock_actual, r.stock_minimo, r.stock_maximo, r.caducidad].join(','))).join('\r\n') + '\r\n';
fs.writeFileSync(inventoryPath, out, 'utf8');
console.log('inventory.csv actualizado. Filas:', invRows.length);
