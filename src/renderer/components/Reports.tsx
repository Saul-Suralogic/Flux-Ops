import React, { useEffect, useState, useMemo } from 'react'
import { Line, Bar, Pie } from 'react-chartjs-2'
import 'chart.js/auto'

// Helper utilities available to all chart components in this file
const getCssVar = (name: string, fallback: string) => {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name)
    return (v || fallback).trim() || fallback
  } catch (e) { return fallback }
}
const hexToRgba = (hex: string, alpha = 1) => {
  try {
    const h = hex.replace('#','').trim()
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
    const bigint = parseInt(full, 16)
    const r = (bigint >> 16) & 255
    const g = (bigint >> 8) & 255
    const b = bigint & 255
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  } catch (e) {
    return hex
  }
}

// Theme color shortcuts (safe to call at module load; fallback provided)
const THEME_PRIMARY = getCssVar('--primary', '#F59A57')
const THEME_TEAL = getCssVar('--teal-400', '#26d4b6')
const THEME_PINK_LIGHT = getCssVar('--pink-300', 'rgba(245,154,87,0.18)')
const THEME_DANGER = '#d63031'
// Employee pie chart colors (Admin, Juan, Jose, Sin asignar) - Moderno Suave
const EMPLOYEE_COLORS = ['#F59A57', '#7C5CC4', '#2AB7A9', '#CED7E0']

export default function Reports({ allSales: sharedSales = [], salesLoaded = false, products: sharedProducts = [], productsLoaded = false }: { allSales?: any[]; salesLoaded?: boolean; products?: any[]; productsLoaded?: boolean }) {
  const [data, setData] = useState<any>(null)

  // Use module-level helpers and THEME_* constants defined above so
  // nested chart components can access them without scope issues.
  const primary = THEME_PRIMARY
  const teal = THEME_TEAL
  const pinkLight = THEME_PINK_LIGHT
  const danger = THEME_DANGER

  const load = async () => {
    const r = await (window as any).api.getReports()
    setData(r)
  }

  useEffect(() => {
    load()
    // also load staff and all sales for filters
    ;(async () => {
      try {
        const s = await (window as any).api.getStaff()
        setStaff(s || [])
      } catch (e) {
        setStaff([])
      }
      try {
        const rec = await (window as any).api.getRecipes()
        setRecipes(rec || [])
      } catch (e) {
        setRecipes([])
      }
    })()
  }, [])

  useEffect(() => {
    setAllSales(sharedSales || [])
  }, [sharedSales])

  useEffect(() => {
    setProducts(sharedProducts || [])
  }, [sharedProducts])


  const [staff, setStaff] = useState<any[]>([])
  const [allSales, setAllSales] = useState<any[]>([])
  const [recipes, setRecipes] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [selectedStaff, setSelectedStaff] = useState<number | 'all'>('all')
  const [rangeStart, setRangeStart] = useState<string>('')
  const [rangeEnd, setRangeEnd] = useState<string>('')
  const [chartMetric, setChartMetric] = useState<'units' | 'revenue'>('units')
  
  // single month/year selector (used to build rangeStart/rangeEnd)
  const [startMonth, setStartMonth] = useState<string>('')
  const [startYear, setStartYear] = useState<string>(String(new Date().getFullYear()))

  // derive filtered sales for charts
  const filteredSales = useMemo(() => {
    if (!allSales || !allSales.length) return []
    let rows = allSales.slice()
    if (selectedStaff !== 'all') rows = rows.filter(r => Number(r.staff_id) === Number(selectedStaff))
    const parseDMY = (s: string) => {
      if (!s) return new Date('')
      // accept DD/MM/YYYY or ISO
      const m = (s + '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/) 
      if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
      const iso = new Date(s)
      return iso
    }
    if (rangeStart) rows = rows.filter(r => parseDMY(r.created_at) >= new Date(rangeStart))
    if (rangeEnd) rows = rows.filter(r => parseDMY(r.created_at) <= new Date(rangeEnd + 'T23:59:59'))
    return rows
  }, [allSales, selectedStaff, rangeStart, rangeEnd])

  // Helpers for date selects
  const pad = (n: number) => String(n).padStart(2, '0')
  const formatDateDMY = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`
  const makeIsoFromMonth = (y?: string, m?: string, isStart = true) => {
    if (!y || !m) return ''
    const mm = pad(Number(m))
    if (isStart) return `${y}-${mm}-01`
    // last day of month
    const last = new Date(Number(y), Number(m), 0).getDate()
    return `${y}-${mm}-${pad(last)}`
  }

  const daysInMonth = (y?: string, m?: string) => {
    try {
      if (!y || !m) return 31
      return new Date(Number(y), Number(m), 0).getDate()
    } catch (e) { return 31 }
  }

  // year options: from earliest sale year (if any) to current year
  const yearOptions = useMemo(() => {
    const now = new Date()
    const current = now.getFullYear()
    let minYear = current
    if (allSales && allSales.length) {
      for (const s of allSales) {
        const d = s.created_at || ''
        if (!d) continue
        const m = (d + '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
        let y = NaN
        if (m) y = Number(m[3])
        else {
          const dt = new Date(d)
          if (!Number.isNaN(dt.getTime())) y = dt.getFullYear()
        }
        if (!Number.isNaN(y) && y < minYear) minYear = y
      }
    }
    const years: number[] = []
    for (let y = minYear; y <= current; y++) years.push(y)
    return years
  }, [allSales])

  // sync selected month/year into ISO range strings (first..last day of month)
  useEffect(() => {
    setRangeStart(makeIsoFromMonth(startYear, startMonth, true))
    setRangeEnd(makeIsoFromMonth(startYear, startMonth, false))
  }, [startMonth, startYear])

  const chartReady = true
  const ChartComponentsAvailable = typeof Line !== 'undefined' && typeof Bar !== 'undefined'

  // aggregate filteredSales by day (labels as DD/MM/YYYY)
  const salesByDayFiltered = useMemo(() => {
    const map: Record<string, { dateObj: Date; count: number; revenue: number }> = {}
    const parseDMY = (s: string) => {
      if (!s) return null
      const m = (s + '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
      if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
      const iso = new Date(s)
      if (!Number.isNaN(iso.getTime())) return iso
      return null
    }
    for (const s of filteredSales) {
      const dObj = parseDMY(s.created_at || '')
      if (!dObj) continue
      const label = formatDateDMY(dObj)
      if (!map[label]) map[label] = { dateObj: dObj, count: 0, revenue: 0 }
      map[label].count += Number(s.cantidad || 1)
      map[label].revenue += Number(s.total || 0)
    }
    const keys = Object.keys(map).sort((a,b) => map[a].dateObj.getTime() - map[b].dateObj.getTime())
    return keys.map(k => ({ day: k, count: map[k].count, revenue: map[k].revenue }))
  }, [filteredSales])

  // aggregate sales by product category (use products list when available,
  // otherwise try keyword matching). Returns both units (`counts`) and `revenue`.
  const categoryShare = useMemo(() => {
    const countsMap: Record<string, number> = {}
    const revenueMap: Record<string, number> = {}
    const keywords: Record<string, string[]> = {
      'Entradas Americanas': ['entrada','american','entradas'],
      'Ensaladas': ['ensalad','ensalada'],
      'Kids': ['kids','kid','niño','nino','children'],
      'Extras': ['extra','guarnicion','guarnición','adicional','extras']
    }

    const findCategoryForSale = (s: any) => {
      try {
        const pid = String(s.product_id || s.productId || '').trim()
        if (pid && products && products.length) {
          const p = products.find((x: any) => String(x.id) === pid)
          if (p) return (p.subcategory || p.category || p.categoria || 'Otros')
        }
        const pnameRaw = String(s.product || s.product_nombre || s.productName || '').toLowerCase()
        if (products && products.length) {
          const p2 = products.find((x: any) => ((x.nombre || x.name || '') + '').toLowerCase() === pnameRaw)
          if (p2) return (p2.subcategory || p2.category || p2.categoria || 'Otros')
        }
        for (const cat of Object.keys(keywords)) {
          for (const kw of keywords[cat]) {
            if (pnameRaw.includes(kw)) return cat
          }
        }
      } catch (e) {}
      return 'Otros'
    }

    for (const s of filteredSales) {
      const cat = findCategoryForSale(s) || 'Otros'
      countsMap[cat] = (countsMap[cat] || 0) + Number(s.cantidad || 1)
      revenueMap[cat] = (revenueMap[cat] || 0) + Number(s.total || 0)
    }

    const items = Object.keys(countsMap).map(k => ({ k, counts: countsMap[k] || 0, revenue: revenueMap[k] || 0 })).sort((a,b) => b.counts - a.counts)
    // default sort by counts; consuming code may reorder by revenue when needed
    return { labels: items.map(i=>i.k), counts: items.map(i=>i.counts), revenue: items.map(i=>Number(i.revenue.toFixed(2))) }
  }, [filteredSales, products])

  // Prepare category display sorted according to selected metric (units or revenue)
  const displayCategory = useMemo(() => {
    const labels = categoryShare.labels || []
    const counts = categoryShare.counts || []
    const revenue = categoryShare.revenue || []
    const items = labels.map((l: string, i: number) => ({ label: l, counts: counts[i] || 0, revenue: revenue[i] || 0 }))
    const sorted = items.sort((a,b) => chartMetric === 'revenue' ? (b.revenue - a.revenue) : (b.counts - a.counts))
    return { labels: sorted.map(it => it.label), data: sorted.map(it => chartMetric === 'revenue' ? it.revenue : it.counts) }
  }, [categoryShare, chartMetric])

  // aggregate ALL sales by day (labels as DD/MM/YYYY)
  const salesByDayAll = useMemo(() => {
    const map: Record<string, { dateObj: Date; count: number; revenue: number }> = {}
    const parseDMY = (s: string) => {
      if (!s) return null
      const m = (s + '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
      if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
      const iso = new Date(s)
      if (!Number.isNaN(iso.getTime())) return iso
      return null
    }
    for (const s of allSales) {
      const dObj = parseDMY(s.created_at || '')
      if (!dObj) continue
      const label = formatDateDMY(dObj)
      if (!map[label]) map[label] = { dateObj: dObj, count: 0, revenue: 0 }
      map[label].count += Number(s.cantidad || 1)
      map[label].revenue += Number(s.total || 0)
    }
    const keys = Object.keys(map).sort((a,b) => map[a].dateObj.getTime() - map[b].dateObj.getTime())
    return keys.map(k => ({ day: k, count: map[k].count, revenue: map[k].revenue }))
  }, [allSales])

  const chartData = useMemo(() => {
    const labels = salesByDayFiltered.map((r: any) => r.day)
    const counts = salesByDayFiltered.map((r: any) => r.count)
    const revenue = salesByDayFiltered.map((r: any) => Number(r.revenue.toFixed(2)))
    return { labels, counts, revenue }
  }, [salesByDayFiltered])

  // Chart data for ALL sales (totals por día)
  const chartDataAll = useMemo(() => {
    const labels = salesByDayAll.map((r: any) => r.day)
    const counts = salesByDayAll.map((r: any) => r.count)
    const revenue = salesByDayAll.map((r: any) => Number(r.revenue.toFixed(2)))
    return { labels, counts, revenue }
  }, [salesByDayAll])

  // determine if any filters are active and pick active chart data
  const filtersActive = (selectedStaff !== 'all') || Boolean(rangeStart) || Boolean(rangeEnd)
  const activeChart = useMemo(() => {
    if (filtersActive) return { labels: chartData.labels || [], counts: chartData.counts || [], revenue: chartData.revenue || [] }
    return { labels: chartDataAll.labels || [], counts: chartDataAll.counts || [], revenue: chartDataAll.revenue || [] }
  }, [filtersActive, chartData, chartDataAll])

  // compute ingredient consumption from sales using recipes
  const consumptionFromSales = useMemo(() => {
    // Always compute consumption from ALL sales (show totals even when filters are active)
    const baseSales = allSales
    if (!baseSales || !baseSales.length) return []
    if (!recipes || !recipes.length) return []

    const normalize = (v: any) => String(v || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9 ]/gi, '').trim().toLowerCase()

    const recipeMap: Record<string, any[]> = {}
    for (const r of recipes) {
      const pid = String(r.product_id || r.productId || '').trim()
      if (pid) {
        recipeMap[pid] = recipeMap[pid] || []
        recipeMap[pid].push(r)
      }
      const pname = normalize(r.product || r.product_name || '')
      if (pname) {
        recipeMap[`name:${pname}`] = recipeMap[`name:${pname}`] || []
        recipeMap[`name:${pname}`].push(r)
      }
    }

    const ingMap: Record<string, { consumed: number; unidad?: string }> = {}
    const missing = new Set<string>()

    console.debug('consumptionFromSales: recipes=', recipes.length, 'baseSales=', baseSales.length, 'sampleSales=', baseSales.slice(0,5), 'sampleRecipes=', recipes.slice(0,5))

    for (const s of baseSales) {
      const qty = Number(s.cantidad || 1)
      const pid = String(s.product_id || s.productId || '').trim()
      let recipeLines: any[] = []

      if (pid && recipeMap[pid]) recipeLines = recipeMap[pid]

      if (!recipeLines.length) {
        const prodName = normalize(s.product || s.product_nombre || s.productName || '')
        if (prodName) recipeLines = recipeMap[`name:${prodName}`] || []
        if (!recipeLines.length) missing.add(prodName || `#${pid || 'unknown'}`)
      }

      if (!recipeLines.length) {
        const prodName = normalize(s.product || s.product_nombre || s.productName || '')
        recipeLines = recipes.filter(r => {
          const rid = String(r.product_id || r.productId || r.product || '').trim()
          const rname = normalize(r.product || r.product_name || '')
          return (rid && pid && rid === pid) || (rname && prodName && rname === prodName)
        })
        if (!recipeLines.length) missing.add(String(s.product || s.product_nombre || s.productName || pid || 'unknown'))
      }

      for (const rl of recipeLines) {
        const name = rl.ingredient || rl.nombre || rl.ingr || rl.ingredient
        const used = Number(rl.cantidad_usada || rl.cantidad || rl.amount || 0)
        const unidad = rl.unidad || rl.unit || ''
        if (!name) continue
        ingMap[name] = ingMap[name] || { consumed: 0, unidad }
        ingMap[name].consumed += used * qty
      }
    }

    let items = Object.keys(ingMap).map(k => ({ nombre: k, consumed: ingMap[k].consumed, unidad: ingMap[k].unidad }))
    if (!items.length) console.debug('consumptionFromSales: no ingredient matches found; missing products sample=', Array.from(missing).slice(0,10))

    // Fallback: if aggregation failed and NO filters are active, try using precomputed `data.consumption` from backend reports
    if (!items.length && !filtersActive && data && Array.isArray((data as any).consumption) && (data as any).consumption.length) {
      console.debug('consumptionFromSales: falling back to data.consumption from backend', (data as any).consumption.slice(0,5))
      const fallback = (data as any).consumption.map((it: any) => ({
        nombre: it.nombre || it.name || it.ingredient || '',
        consumed: Number(it.consumed ?? it.value ?? it.amount ?? it.qty ?? 0),
        unidad: it.unidad || it.unit || ''
      })).filter((it: any) => it.nombre)
      if (fallback.length) {
        items = fallback.sort((a:any,b:any) => Number(b.consumed||0) - Number(a.consumed||0))
      }
    }

    return items.sort((a,b) => b.consumed - a.consumed)
  }, [allSales, recipes, data])

  // Match diagnostics: how many sales matched a recipe and which product keys are missing
  const consumptionMatchInfo = useMemo(() => {
    // Diagnostics should also reflect matching against ALL sales (consistency with consumption)
    const baseSales = allSales
    if (!baseSales || !baseSales.length) return { matched: 0, unmatchedProducts: [] }
    if (!recipes || !recipes.length) return { matched: 0, unmatchedProducts: [] }

    const normalize = (v: any) => String(v || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9 ]/gi, '').trim().toLowerCase()
    const recipeMap: Record<string, any[]> = {}
    for (const r of recipes) {
      const rawPid = r.product_id ?? r.productId ?? r.product
      const pid = String(rawPid ?? '').trim()
      if (pid && pid !== 'undefined' && pid !== 'null') {
        recipeMap[pid] = recipeMap[pid] || []
        recipeMap[pid].push(r)
        const pidNum = Number(pid)
        if (!Number.isNaN(pidNum)) recipeMap[String(pidNum)] = recipeMap[String(pidNum)] || []
      }
      const pname = normalize(r.product || r.product_name || '')
      if (pname) recipeMap[`name:${pname}`] = recipeMap[`name:${pname}`] || []
    }

    let matched = 0
    const missing = new Set<string>()
    for (const s of baseSales) {
      const pid = String(s.product_id ?? s.productId ?? s.product ?? '').trim()
      let ok = false
      if (pid && (recipeMap[pid] || recipeMap[String(Number(pid))])) ok = true
      if (!ok) {
        const prodName = normalize(s.product || s.product_nombre || s.productName || '')
        if (prodName && recipeMap[`name:${prodName}`]) ok = true
      }
      if (ok) matched++
      else missing.add(String(s.product || s.product_nombre || s.productName || s.product_id || s.productId || '#'))
    }
    return { matched, unmatchedProducts: Array.from(missing).slice(0,12) }
  }, [allSales, recipes])

  // employee and product shares (pie charts)
  const employeeShare = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of filteredSales) {
      const name = s.staff || (s.staff_id ? (staff.find(x=>x.id===s.staff_id)?.nombre || ('#'+s.staff_id)) : 'Sin asignar')
      map[name] = (map[name] || 0) + Number(s.total || 0)
    }
    const labels = Object.keys(map)
    const data = labels.map(l => map[l])
    return { labels, data }
  }, [filteredSales, staff])

  const productShare = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of filteredSales) {
      const name = s.product || ('#'+s.product_id)
      map[name] = (map[name] || 0) + Number(s.total || 0)
    }
    const items = Object.keys(map).map(k=>({ k, v: map[k] })).sort((a,b)=> b.v - a.v).slice(0,10)
    const labels = items.map(i=>i.k)
    const data = items.map(i=>i.v)
    return { labels, data }
  }, [filteredSales])

  const totalsFiltered = useMemo(() => {
    const totalTickets = new Set(filteredSales.map((sale) => String(sale.ticket_id || sale.id || ''))).size
    // totalCount: sum of `cantidad` (items sold)
    const totalCount = filteredSales.reduce((acc, s) => acc + Number(s.cantidad || 1), 0)
    const totalRevenue = filteredSales.reduce((acc, s) => acc + Number(s.total || 0), 0)
    return { totalTickets, totalCount, totalRevenue }
  }, [filteredSales])

  const ticketAvg = useMemo(() => {
    const tickets = Number(totalsFiltered.totalTickets || 0)
    const revenue = Number(totalsFiltered.totalRevenue || 0)
    return tickets > 0 ? (revenue / tickets) : 0
  }, [totalsFiltered])

  const prevTicketAvg = useMemo(() => {
    try {
      if (!rangeStart || !rangeEnd) return null
      const start = new Date(rangeStart)
      const end = new Date(rangeEnd + 'T23:59:59')
      const periodMs = end.getTime() - start.getTime() + 1
      const prevEnd = new Date(start.getTime() - 1)
      const prevStart = new Date(prevEnd.getTime() - periodMs + 1)
      const parseDMY = (s: string) => {
        if (!s) return null
        const m = (s + '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
        if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
        const iso = new Date(s)
        if (!Number.isNaN(iso.getTime())) return iso
        return null
      }
      const prevRows = allSales.filter(r => {
        const d = parseDMY(r.created_at || '')
        if (!d) return false
        return d.getTime() >= prevStart.getTime() && d.getTime() <= prevEnd.getTime()
      })
      if (!prevRows.length) return null
      const tickets = new Set(prevRows.map((row) => String(row.ticket_id || row.id || ''))).size
      const revenue = prevRows.reduce((acc, s) => acc + Number(s.total || 0), 0)
      return tickets > 0 ? (revenue / tickets) : null
    } catch (e) { return null }
  }, [rangeStart, rangeEnd, allSales])

  // Producto más vendido (por unidades) basado en filteredSales
  const topSoldProduct = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of filteredSales) {
      const name = s.product || ('#' + s.product_id)
      map[name] = (map[name] || 0) + Number(s.cantidad || 1)
    }
    const items = Object.keys(map).map(k => ({ name: k, qty: map[k] })).sort((a,b) => b.qty - a.qty)
    return items[0] || null
  }, [filteredSales])

  // Producto/ingrediente más usado según data.consumption
  const topUsedProduct = useMemo(() => {
    const list = consumptionFromSales || []
    if (!list.length) return null
    let top = list[0]
    for (const it of list) {
      if (Number(it.consumed || 0) > Number(top.consumed || 0)) top = it
    }
    return top
  }, [consumptionFromSales])

  if (!data || !salesLoaded || !productsLoaded) return <div>Cargando reportes...</div>

  return (
    <div>
      <div className="reports-topbar">
        <div className="reports-filters">
          <label>Filtrar por vendedor:</label>
          <select value={selectedStaff as any} onChange={(e) => setSelectedStaff(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">Todos</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <label style={{ marginLeft: 8 }}>Mes</label>
          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginRight: 8 }}>
            <select value={startMonth} onChange={(e) => setStartMonth(e.target.value)}>
              <option value="">Todos</option>
              {['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'].map((m,idx) => (
                <option key={idx} value={String(idx+1)}>{m}</option>
              ))}
            </select>
            <select value={startYear} onChange={(e) => setStartYear(e.target.value)}>
              <option value="">Todos</option>
              {yearOptions.map(y => (<option key={y} value={String(y)}>{y}</option>))}
            </select>
            <div style={{ display: 'inline-flex', gap: 6, marginLeft: 8, alignItems: 'center' }}>
              <button className={`btn ${chartMetric === 'units' ? 'primary' : 'ghost'}`} onClick={() => setChartMetric('units')}>Unidades</button>
              <button className={`btn ${chartMetric === 'revenue' ? 'primary' : 'ghost'}`} onClick={() => setChartMetric('revenue')}>Ingresos</button>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginLeft: 0 }}>
          <div className="reports-cards">
            <div className="panel report-card report-center" style={{ color: '#000' }}>
              <div className="panel-header" style={{ color: '#000' }}><strong>Ventas totales</strong></div>
              <div className="panel-body">
                <div style={{ fontSize: 12, color: '#666' }}>Ventas totales </div>
                <div className="report-value" style={{ fontSize: 20, fontWeight: 700 }}>{Number(totalsFiltered.totalTickets || 0).toLocaleString()}</div>
              </div>
            </div>

            <div className="panel report-card report-center" style={{ color: '#000' }}>
              <div className="panel-header" style={{ color: '#000' }}><strong>Ingresos</strong></div>
              <div className="panel-body">
                <div style={{ fontSize: 12, color: '#666' }}>Ingresos totales </div>
                <div className="report-value" style={{ fontSize: 20, fontWeight: 700 }}>{`$${Number(totalsFiltered.totalRevenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</div>
              </div>
            </div>

            <div className="panel report-card report-center" style={{ color: '#000' }}>
              <div className="panel-header" style={{ color: '#000' }}><strong>Días</strong></div>
              <div className="panel-body">
                <div style={{ fontSize: 12, color: '#666' }}>Días con ventas</div>
                <div className="report-value" style={{ fontSize: 16 }}>{salesByDayFiltered.length} días</div>
              </div>
            </div>

            <div className="panel report-card" style={{ color: '#000' }}>
              <div className="panel-header" style={{ color: '#000' }}><strong>Más vendido</strong></div>
              <div className="panel-body">
                <div style={{ fontSize: 12, color: '#666' }}>Producto más vendido</div>
                <div className="report-value" style={{ fontSize: 16, fontWeight: 700 }}>{topSoldProduct ? `${topSoldProduct.name} — ${topSoldProduct.qty} uds` : '—'}</div>
              </div>
            </div>

            <div className="panel report-card" style={{ color: '#000' }}>
              <div className="panel-header" style={{ color: '#000' }}><strong>Ticket promedio</strong></div>
              <div className="panel-body">
                <div style={{ fontSize: 12, color: '#666' }}>Por orden</div>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <div className="report-value" style={{ fontSize: 20, fontWeight: 700 }}>{`$${Number(ticketAvg || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</div>
                  {(prevTicketAvg !== null && prevTicketAvg > 0) && (() => {
                    const diff = Number(ticketAvg || 0) - Number(prevTicketAvg || 0)
                    const pct = (diff / Number(prevTicketAvg || 1)) * 100
                    const up = pct >= 0
                    const color = up ? '#16A34A' : '#EF4444'
                    const symbol = up ? '▲' : '▼'
                    return <div style={{ color, fontSize: 12, fontWeight:700 }}>{symbol} {Math.abs(pct).toFixed(1)}%</div>
                  })()}
                </div>
                <div style={{ fontSize: 12, color: '#666' }}>vs. período anterior</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main charts layout: big line chart then grid of smaller charts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
        <div className="panel">
          <h4>Unidades por día</h4>
              <div style={{ height: 260 }}>
            {ChartComponentsAvailable ? (
              (() => {
                const metricLabel = chartMetric === 'units' ? 'Unidades' : 'Ingresos'
                const metricData = chartMetric === 'units' ? (activeChart.counts || []) : (activeChart.revenue || [])
                return <Line data={{ labels: activeChart.labels, datasets: [{ label: metricLabel, data: metricData, borderColor: primary, backgroundColor: hexToRgba(primary, 0.12), tension: 0.3, fill: true }] }} options={{ responsive: true, maintainAspectRatio: false }} />
              })()
            ) : <div>No hay componentes de chart disponibles</div>}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
          <div className="panel">
            <h4>Top productos</h4>
            <div style={{ height: 340 }}>
              <TopProductsChart filteredSales={filteredSales} metric={chartMetric} />
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="panel">
            <h4>{`Top subcategorías — ${chartMetric === 'units' ? 'Unidades' : 'Ingresos'}`}</h4>
            <div style={{ height: 220 }}>
              {(() => {
                const metricLabel = chartMetric === 'units' ? 'Unidades' : 'Ingresos'
                return (
                  <Bar
                    data={{ labels: (displayCategory.labels || []), datasets: [{ label: metricLabel, data: (displayCategory.data || []), backgroundColor: THEME_PRIMARY }] }}
                    options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }}
                  />
                )
              })()}
            </div>
          </div>

          <div className="panel">
            <h4>{chartMetric === 'units' ? 'Ventas por empleado (cantidad)' : 'Ventas por empleado (ingresos)'}</h4>
            <div style={{ height: 220 }}>
              <EmployeeChart filteredSales={filteredSales} staffList={staff} metric={chartMetric} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// Helper chart components
function EmployeeChart({ filteredSales, staffList, metric }: { filteredSales: any[], staffList: any[], metric: 'units' | 'revenue' }){
  const map: Record<string, number> = {}
  for (const s of filteredSales) {
    const name = s.staff || (s.staff_id ? (staffList.find(x=>x.id===s.staff_id)?.nombre || ('#'+s.staff_id)) : 'Sin asignar')
    const value = metric === 'revenue' ? Number(s.total || 0) : Number(s.cantidad || 1)
    map[name] = (map[name] || 0) + value
  }
  const labels = Object.keys(map)
  const data = labels.map(l => map[l])
  const colors = labels.map((_,i) => EMPLOYEE_COLORS[i] || THEME_PRIMARY)
  const label = metric === 'revenue' ? 'Ingresos por empleado' : 'Cantidad por empleado'
  return <div style={{ height: 220 }}><Pie data={{ labels, datasets: [{ label, data, backgroundColor: colors, borderColor: '#fff', borderWidth: 2 }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }} /></div>
}

function TopProductsChart({ filteredSales, metric }: { filteredSales: any[], metric: 'units' | 'revenue' }){
  const map: Record<string, { count:number; revenue:number }> = {}
  for (const s of filteredSales) {
    const name = s.product || ('#'+s.product_id)
    if (!map[name]) map[name] = { count:0, revenue:0 }
    map[name].count += Number(s.cantidad || 1)
    map[name].revenue += Number(s.total || 0)
  }
  const items = Object.keys(map).map(k=>({ name: k, ...map[k]})).sort((a,b)=> metric === 'revenue' ? b.revenue - a.revenue : b.count - a.count).slice(0,10)
  const labels = items.map(i=>i.name)
  const data = items.map(i=> metric === 'revenue' ? i.revenue : i.count)
  const label = metric === 'revenue' ? 'Ingresos' : 'Unidades vendidas'
  return <div style={{ height: '100%' }}><Bar data={{ labels, datasets: [{ label, data, backgroundColor: THEME_PRIMARY }] }} options={{ responsive: true, maintainAspectRatio: false }} /></div>
}
