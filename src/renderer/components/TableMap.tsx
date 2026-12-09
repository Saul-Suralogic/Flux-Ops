import React, { useEffect, useState } from 'react'

type ProviderStatus = 'disponible' | 'agendado'
type ViewMode = 'calendario' | 'proveedores'

type Appointment = {
  id: number
  date: string
  time: string
  purpose: string
}

type Provider = {
  id: number
  codigo: string
  nombre: string
  contacto: string
  telefono: string
  brands: string[]
  receiveDays: string[]
  status: ProviderStatus
  nextVisit: string
  appointments: Appointment[]
}

const weekDays = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab']

const mockProviders: Provider[] = [
  {
    id: 1,
    codigo: 'NK',
    nombre: 'Nike Dominicana',
    contacto: 'Laura Perez',
    telefono: '829-555-0101',
    brands: ['Nike', 'Jordan'],
    receiveDays: ['Lun', 'Jue'],
    status: 'agendado',
    nextVisit: '2026-05-08',
    appointments: [
      { id: 101, date: '2026-05-08', time: '09:00', purpose: 'Reposicion tenis running' },
    ],
  },
  {
    id: 2,
    codigo: 'NC',
    nombre: 'New Era Caps',
    contacto: 'Carlos Mena',
    telefono: '809-555-0210',
    brands: ['New Era', '9Fifty'],
    receiveDays: ['Mie', 'Vie'],
    status: 'disponible',
    nextVisit: '2026-05-09',
    appointments: [
      { id: 201, date: '2026-05-09', time: '11:30', purpose: 'Revision gorras nuevas' },
    ],
  },
]

function normalizeProvider(raw: any): Provider {
  return {
    id: Number(raw?.id ?? Date.now()),
    codigo: String(raw?.codigo ?? raw?.clave ?? raw?.nombre?.slice(0, 2)?.toUpperCase() ?? 'PV'),
    nombre: String(raw?.nombre ?? 'Proveedor'),
    contacto: String(raw?.contacto ?? 'Sin contacto'),
    telefono: String(raw?.telefono ?? 'Sin telefono'),
    brands: Array.isArray(raw?.brands) ? raw.brands.map((brand: any) => String(brand)) : [],
    receiveDays: Array.isArray(raw?.receiveDays) ? raw.receiveDays.map((day: any) => String(day)) : [],
    status: raw?.status === 'agendado' ? 'agendado' : 'disponible',
    nextVisit: String(raw?.nextVisit ?? ''),
    appointments: Array.isArray(raw?.appointments)
      ? raw.appointments.map((appointment: any, index: number) => ({
          id: Number(appointment?.id ?? Date.now() + index),
          date: String(appointment?.date ?? ''),
          time: String(appointment?.time ?? '09:00'),
          purpose: String(appointment?.purpose ?? 'Cita de inventario'),
        }))
      : [],
  }
}

function weekdayFromDate(value: string) {
  if (!value) return ''
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return ''
  const index = parsed.getDay() === 0 ? 6 : parsed.getDay() - 1
  return weekDays[index] || ''
}

export default function Providers({ selectable, onSelect, selectedId, compact }: { selectable?: boolean, onSelect?: (t: any) => void, selectedId?: number | null, compact?: boolean }) {
  const [providers, setProviders] = useState<Provider[]>([])
  const [selectedProviderId, setSelectedProviderId] = useState<number | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('calendario')

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (!selectedProviderId && providers.length > 0) setSelectedProviderId(providers[0].id)
  }, [providers, selectedProviderId])

  async function load() {
    try {
      // @ts-ignore
      const result = await window.api.invoke('getProviders')
      if (Array.isArray(result) && result.length > 0) {
        setProviders(result.slice(0, 2).map(normalizeProvider))
        return
      }
    } catch (error) {
      console.warn('getProviders unavailable, using local providers view', error)
    }
    setProviders(mockProviders)
  }

  const selectedProvider = providers.find((provider) => provider.id === selectedProviderId) || providers[0] || null
  const scheduledCount = providers.filter((provider) => provider.status === 'agendado').length

  function selectProvider(provider: Provider) {
    setSelectedProviderId(provider.id)
    if (selectable && onSelect) onSelect(provider)
  }

  function toggleStatus(providerId: number) {
    setProviders((current) => current.map((provider) => {
      if (provider.id !== providerId) return provider
      return { ...provider, status: provider.status === 'agendado' ? 'disponible' : 'agendado' }
    }))
  }

  return (
    <div className="table-map" style={compact ? { maxHeight: 420, overflowY: 'auto' } : {}}>
      <div className="table-map-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 className="map-title" style={{ marginBottom: 6 }}>Proveedores</h3>
          <div style={{ color: '#6b7280', fontSize: 14 }}>Gestion simple para tienda de tenis y gorras.</div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={() => setViewMode('calendario')} className="import-btn" style={{ background: viewMode === 'calendario' ? '#ef4444' : '#111827' }}>Calendario</button>
          <button onClick={() => setViewMode('proveedores')} className="import-btn" style={{ background: viewMode === 'proveedores' ? '#ef4444' : '#111827' }}>Gestor</button>
        </div>
      </div>

      <div className="table-map-inner" style={{ display: 'grid', gap: 18 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(140px, 1fr))', gap: 14 }}>
          <div className="summary-card" style={{ padding: 18, borderRadius: 18, background: '#fff', boxShadow: '0 20px 50px rgba(15, 23, 42, 0.08)' }}>
            <div style={{ fontSize: 13, color: '#6b7280' }}>Proveedores</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: '#111827' }}>{providers.length}</div>
          </div>
          <div className="summary-card" style={{ padding: 18, borderRadius: 18, background: '#fff', boxShadow: '0 20px 50px rgba(15, 23, 42, 0.08)' }}>
            <div style={{ fontSize: 13, color: '#6b7280' }}>Con cita</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: '#b91c1c' }}>{scheduledCount}</div>
          </div>
          <div className="summary-card" style={{ padding: 18, borderRadius: 18, background: '#fff', boxShadow: '0 20px 50px rgba(15, 23, 42, 0.08)' }}>
            <div style={{ fontSize: 13, color: '#6b7280' }}>Marcas</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: '#111827' }}>{providers.reduce((total, provider) => total + provider.brands.length, 0)}</div>
          </div>
        </div>

        {viewMode === 'calendario' ? (
          <div style={{ background: '#fff', borderRadius: 24, padding: 20, boxShadow: '0 20px 50px rgba(15, 23, 42, 0.06)' }}>
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#111827' }}>Calendario semanal</div>
              <div style={{ fontSize: 13, color: '#6b7280' }}>Ve rapido que dia recibe cada proveedor.</div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.6fr repeat(6, minmax(90px, 1fr))', gap: 12 }}>
              <div style={{ padding: '12px 14px', background: '#f8fafc', borderRadius: 16, fontSize: 13, fontWeight: 700, color: '#475569' }}>Proveedor</div>
              {weekDays.map((day) => (
                <div key={day} style={{ padding: '12px 10px', borderRadius: 16, background: '#f8fafc', color: '#475569', fontWeight: 700, textAlign: 'center' }}>{day}</div>
              ))}

              {providers.map((provider) => (
                <React.Fragment key={provider.id}>
                  <button
                    onClick={() => selectProvider(provider)}
                    style={{ border: selectedProvider?.id === provider.id || selectedId === provider.id ? '2px solid #14b8a6' : '1px solid #e5e7eb', background: '#fff', borderRadius: 18, padding: 14, textAlign: 'left', cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 800, color: '#111827' }}>{provider.nombre}</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>{provider.brands.join(' · ')}</div>
                  </button>
                  {weekDays.map((day) => {
                    const hasReceiveDay = provider.receiveDays.includes(day)
                    const appointment = provider.appointments.find((item) => weekdayFromDate(item.date) === day)
                    return (
                      <div key={`${provider.id}-${day}`} style={{ minHeight: 86, borderRadius: 18, padding: 10, background: hasReceiveDay ? '#ecfeff' : '#f8fafc', border: hasReceiveDay ? '1px solid #99f6e4' : '1px solid #e5e7eb' }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: hasReceiveDay ? '#0f766e' : '#94a3b8' }}>{hasReceiveDay ? 'Recibe' : 'Libre'}</div>
                        {appointment ? (
                          <>
                            <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: '#111827' }}>{appointment.time}</div>
                            <div style={{ fontSize: 12, color: '#6b7280' }}>{appointment.purpose}</div>
                          </>
                        ) : null}
                      </div>
                    )
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '1fr 0.95fr', gap: 18 }}>
            <div style={{ background: '#fff', borderRadius: 24, padding: 20, boxShadow: '0 20px 50px rgba(15, 23, 42, 0.06)' }}>
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#111827' }}>Gestor de proveedores</div>
                <div style={{ fontSize: 13, color: '#6b7280' }}>Pocos datos, visual claro y enfocado en citas.</div>
              </div>

              <div style={{ display: 'grid', gap: 12 }}>
                {providers.map((provider) => (
                  <button
                    key={provider.id}
                    onClick={() => selectProvider(provider)}
                    style={{ border: selectedProvider?.id === provider.id || selectedId === provider.id ? '2px solid #14b8a6' : '1px solid #e5e7eb', background: '#fff', borderRadius: 20, padding: 18, textAlign: 'left', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'start' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                          <div style={{ width: 42, height: 42, borderRadius: 14, background: '#111827', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800 }}>{provider.codigo}</div>
                          <div>
                            <div style={{ fontSize: 17, fontWeight: 800, color: '#111827' }}>{provider.nombre}</div>
                            <div style={{ fontSize: 13, color: '#6b7280' }}>{provider.contacto} · {provider.telefono}</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                          {provider.brands.map((brand) => (
                            <span key={brand} style={{ background: '#f3f4f6', color: '#374151', padding: '5px 10px', borderRadius: 999, fontSize: 12 }}>{brand}</span>
                          ))}
                        </div>
                        <div style={{ fontSize: 12, color: '#6b7280' }}>Dias de entrega: {provider.receiveDays.join(', ')}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleStatus(provider.id)
                        }}
                        style={{ border: 'none', background: provider.status === 'agendado' ? '#fee2e2' : '#dcfce7', color: provider.status === 'agendado' ? '#b91c1c' : '#15803d', borderRadius: 12, padding: '8px 12px', cursor: 'pointer', fontWeight: 700 }}
                      >
                        {provider.status === 'agendado' ? 'Con cita' : 'Disponible'}
                      </button>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ background: '#fff', borderRadius: 24, padding: 20, boxShadow: '0 20px 50px rgba(15, 23, 42, 0.06)' }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#111827', marginBottom: 12 }}>Detalle rapido</div>
              {selectedProvider ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 16 }}>
                    <div>
                      <div style={{ fontSize: 22, fontWeight: 900, color: '#111827' }}>{selectedProvider.nombre}</div>
                      <div style={{ fontSize: 14, color: '#6b7280' }}>{selectedProvider.contacto} · {selectedProvider.telefono}</div>
                    </div>
                    <div style={{ minWidth: 54, height: 54, borderRadius: 16, background: '#111827', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800 }}>{selectedProvider.codigo}</div>
                  </div>

                  <div style={{ background: '#f8fafc', borderRadius: 18, padding: 14, marginBottom: 14 }}>
                    <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 6 }}>Marcas que maneja</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {selectedProvider.brands.map((brand) => (
                        <span key={brand} style={{ background: '#fff', border: '1px solid #e5e7eb', color: '#111827', padding: '5px 10px', borderRadius: 999, fontSize: 12 }}>{brand}</span>
                      ))}
                    </div>
                  </div>

                  <div style={{ background: '#f8fafc', borderRadius: 18, padding: 14, marginBottom: 14 }}>
                    <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 6 }}>Proxima cita</div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: '#111827' }}>{selectedProvider.nextVisit || 'Sin fecha'}</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>Recibe los dias: {selectedProvider.receiveDays.join(', ')}</div>
                  </div>

                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#111827', marginBottom: 10 }}>Citas cargadas</div>
                    <div style={{ display: 'grid', gap: 10 }}>
                      {selectedProvider.appointments.map((appointment) => (
                        <div key={appointment.id} style={{ background: '#f8fafc', borderRadius: 16, padding: 14, border: '1px solid #e5e7eb' }}>
                          <div style={{ fontWeight: 800, color: '#111827' }}>{appointment.purpose}</div>
                          <div style={{ fontSize: 12, color: '#6b7280' }}>{appointment.date} · {appointment.time}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ color: '#6b7280' }}>Selecciona un proveedor.</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}