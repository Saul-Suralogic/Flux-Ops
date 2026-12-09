const fs = require('fs');
const path = require('path');

const invPath = path.join(process.cwd(), 'inventory.csv');
const prodPath = path.join(process.cwd(), 'products.csv');
const outPath = path.join(process.cwd(), 'recipes.csv');

if (!fs.existsSync(invPath) || !fs.existsSync(prodPath)) {
  console.error('inventory.csv or products.csv not found');
  process.exit(1);
}

const readCSV = (p) => fs.readFileSync(p, 'utf8').replace(/\r/g,'').split('\n').filter(l=>l.length).map(l=>{
  // naive split keeping quoted commas simple: assume no commas in inventory names
  const parts = [];
  let cur=''; let inQ=false;
  for (let i=0;i<l.length;i++){
    const ch = l[i];
    if (ch==='"') { inQ = !inQ; cur+=ch; continue; }
    if (ch === ',' && !inQ) { parts.push(cur); cur=''; continue; }
    cur+=ch;
  }
  parts.push(cur);
  return parts;
});

const invLines = readCSV(invPath);
const invHeader = invLines.shift();
const inv = {};
for (const cols of invLines) {
  const id = Number(cols[0]);
  const nombre = (cols[1]||'').replace(/^"|"$/g,'').trim();
  const unidad = (cols[2]||'').trim();
  const key = nombre.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9\s]/g,'').trim();
  inv[key] = { id, nombre, unidad };
}

const prods = readCSV(prodPath);
const prodHeader = prods.shift();

let rows = [];
let rid = 1;

const add = (productId, productName, ingredientKey, qty) => {
  const key = ingredientKey.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9\s]/g,'').trim();
  const ing = inv[key];
  if (!ing) return false;
  rows.push([rid++, productId, productName, ing.id, ing.nombre, ing.unidad, qty]);
  return true;
}

for (const cols of prods) {
  const productId = Number(cols[0]);
  const category = (cols[1]||'').toLowerCase();
  const subcat = (cols[2]||'').toLowerCase();
  const name = (cols[3]||'').replace(/^"|"$/g,'').trim();
  const desc = (cols[5]||'').toLowerCase();

  // heuristics
  if (category.includes('hamburg')) {
    // bun, protein, cheese, lettuce, tomato, onion, pickles
    const protein = (/pollo/i.test(name) || /pollo/i.test(desc) || subcat.includes('pollo')) ? 'pollo (pechuga)' : 'carne (res)';
    add(productId, name, 'pan hamburguesa', 1);
    add(productId, name, protein, protein.includes('pollo') ? 120 : 150);
    if (/tocino|bacon/i.test(name) || /tocino/i.test(desc)) add(productId, name, 'tocino', 30);
    if (/suiza|suizo/i.test(desc) || /suiza/i.test(name)) add(productId, name, 'queso suizo', 30);
    else add(productId, name, 'queso cheddar', 30);
    add(productId, name, 'lechuga', 20);
    add(productId, name, 'tomate', 30);
    add(productId, name, 'cebolla', 20);
    if (/aguacate|guacamole/i.test(name) || /aguacate/i.test(desc)) add(productId, name, 'aguacate', 40);
  } else if (category.includes('sushi') || category.includes('gohan') || category.includes('yakimeshi') || category.includes('entradas asiaticas')) {
    // sushi and related
    if (name.toLowerCase().includes('roll') || category.includes('sushi') || name.toLowerCase().includes('cosmo') || name.toLowerCase().includes('california')) {
      add(productId, name, 'arroz para sushi', 120);
      add(productId, name, 'nori', 1);
      if (/surimi|cangrejo|crab/i.test(name) || /surimi/i.test(desc)) add(productId, name, 'surimi', 60);
      if (/aguacate/i.test(desc) || /aguacate/i.test(name)) add(productId, name, 'aguacate', 30);
      if (/queso crema/i.test(desc) || /queso crema/i.test(name)) add(productId, name, 'queso crema', 20);
    } else if (category.includes('yakimeshi') || category.includes('gohan') || name.toLowerCase().includes('yakimeshi') || name.toLowerCase().includes('arroz')) {
      add(productId, name, 'arroz para sushi', 150);
      if (/pollo/i.test(name)||/pollo/i.test(desc)) add(productId, name, 'pollo (pechuga)', 80);
      if (/carne/i.test(name)||/carne/i.test(desc)) add(productId, name, 'carne (res)', 80);
      if (/camar/i.test(name)||/camar/i.test(desc)) add(productId, name, 'surimi', 80);
    }
  } else if (category.includes('ramen')) {
    add(productId, name, 'fideos ramen', 150);
    add(productId, name, 'caldo (pollo/cerdo)', 500);
    add(productId, name, 'ajitama (huevo ramen)', 1);
    add(productId, name, 'champiñones', 30);
    add(productId, name, 'nori', 1);
  } else if (category.includes('entradas') || subcat.includes('papas') || subcat.includes('pollo')) {
    if (subcat.includes('papas') || /papas/i.test(name) || /papas/i.test(desc)) {
      add(productId, name, 'papas', 250);
      add(productId, name, 'aceite para freír', 50);
      add(productId, name, 'sal', 2);
    }
    if (subcat.includes('pollo') || /pollo/i.test(name) || /pollo/i.test(desc)) {
      // tenders
      add(productId, name, 'pollo (pechuga)', 140);
      add(productId, name, 'harina', 40);
      add(productId, name, 'panko (empanizado)', 60);
      add(productId, name, 'huevo', 1);
      add(productId, name, 'aceite para freír', 80);
    }
  } else if (category.includes('ensaladas')) {
    add(productId, name, 'lechuga', 50);
    add(productId, name, 'tomate', 30);
    if (/surimi|cangrejo/i.test(desc) || /surimi/i.test(name)) add(productId, name, 'surimi', 40);
  } else {
    // fallback: try to map by ingredients mentioned in description
    const keywords = ['papas','pollo','carne','arroz','queso crema','aguacate','surimi','nori','lechuga','tomate','huevo'];
    for (const k of keywords) {
      if (desc.includes(k) || name.toLowerCase().includes(k)) add(productId, name, k, k==='huevo'?1: (k==='papas'?200: (k==='arroz'?120:50)) );
    }
  }
}

// write CSV
const header = ['id','product_id','product','ingredient_id','ingredient','unidad','cantidad_usada'].join(',');
const lines = rows.map(r=> r.map(v => typeof v === 'string' && v.includes(',') ? '"'+v.replace(/"/g,'""')+'"' : v).join(','));
fs.writeFileSync(outPath, [header, ...lines].join('\r\n') + '\r\n', 'utf8');
console.log('Wrote', outPath, 'with', rows.length, 'rows');
