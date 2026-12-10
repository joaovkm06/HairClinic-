import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from './api'
import './App.css'

type Screen = 'agenda' | 'schedule' | 'patients' | 'patient-detail' | 'record'
type Patient = { id: number; name: string; profilePhoto?: string }
type AppointmentTimes = { ia: string; ta: string; preStart: string; preEnd: string; extStart: string; extEnd: string; impStart: string; impEnd: string }
type AppointmentType = 'transplant' | 'care' | 'custom'
type AppointmentCategory = { id: string; name: string; color: string }
type RecordAttachment = { name: string; type: string; size: number; blob: Blob; previewUrl?: string }
type TransplantRecord = {
  patientId: number
  categoryId?: string
  responsible?: string
  times?: AppointmentTimes
  regions: { right: string; left: string; medium: string; crown: string }
  photos: RecordAttachment[]
  exams: RecordAttachment[]
  updatedAt: string
}
type StoredRecordAttachment = {
  name: string
  type: string
  size: number
  data?: ArrayBuffer
  blob?: Blob
}
type StoredTransplantRecord = Omit<TransplantRecord, 'photos' | 'exams'> & {
  photos: StoredRecordAttachment[]
  exams: StoredRecordAttachment[]
}

const recordStoreName = 'transplant-records'
const categoryStoreKey = 'hairclinic-appointment-categories'
const cachedPatientsKey = 'hairclinic-cached-patients'
const cachedAppointmentsKey = 'hairclinic-cached-appointments'
const defaultAppointmentCategories: AppointmentCategory[] = [
  { id: 'transplant', name: 'Transplante', color: '#ed2937' },
  { id: 'care', name: 'Cuidados', color: '#0879ed' },
]
const customCategoryColors = ['#7c3aed', '#c2410c', '#0f766e', '#be185d', '#a16207', '#475569']

function loadCachedList<T>(key: string): T[] {
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(cached) ? cached as T[] : []
  } catch {
    return []
  }
}

function cacheList<T>(key: string, items: T[]) {
  try { localStorage.setItem(key, JSON.stringify(items)) } catch { /* O app continua usando os dados da sessão. */ }
}

function isAppointmentCategory(value: unknown): value is AppointmentCategory {
  if (typeof value !== 'object' || value === null) return false
  const category = value as Record<string, unknown>
  return typeof category.id === 'string'
    && typeof category.name === 'string'
    && typeof category.color === 'string'
    && /^#[\da-f]{6}$/i.test(category.color)
}

function loadAppointmentCategories() {
  try {
    const stored = localStorage.getItem(categoryStoreKey)
    if (!stored) return { categories: [] as AppointmentCategory[], error: '' }
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed) || !parsed.every(isAppointmentCategory)) {
      throw new Error('Os dados salvos das categorias estao em formato invalido.')
    }
    return { categories: parsed, error: '' }
  } catch (error) {
    return {
      categories: [] as AppointmentCategory[],
      error: `Erro ao carregar categorias: ${error instanceof Error ? error.message : 'erro desconhecido'}`,
    }
  }
}

function openRecordDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('hairclinic-data', 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(recordStoreName)) {
        database.createObjectStore(recordStoreName, { keyPath: 'patientId' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Nao foi possivel abrir o banco de dados local.'))
  })
}

async function loadTransplantRecord(patientId: number) {
  const database = await openRecordDatabase()
  return new Promise<TransplantRecord | undefined>((resolve, reject) => {
    const transaction = database.transaction(recordStoreName, 'readonly')
    const request = transaction.objectStore(recordStoreName).get(patientId) as IDBRequest<StoredTransplantRecord | undefined>
    request.onsuccess = () => {
      try {
        const record = request.result
        if (!record) {
          resolve(undefined)
          return
        }
        const restoreAttachment = (file: StoredRecordAttachment): RecordAttachment => {
          if (file.data instanceof ArrayBuffer) {
            return { name: file.name, type: file.type, size: file.size, blob: new Blob([file.data], { type: file.type }) }
          }
          if (file.blob instanceof Blob) return { name: file.name, type: file.type, size: file.size, blob: file.blob }
          throw new Error(`O arquivo salvo "${file.name}" esta invalido.`)
        }
        resolve({
          ...record,
          photos: record.photos.map(restoreAttachment),
          exams: record.exams.map(restoreAttachment),
        })
      } catch (error) {
        reject(error)
      }
    }
    request.onerror = () => reject(request.error ?? new Error('Nao foi possivel carregar o prontuario salvo.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => database.close()
  })
}

async function saveTransplantRecord(record: TransplantRecord) {
  const storeAttachments = async (files: RecordAttachment[]): Promise<StoredRecordAttachment[]> =>
    Promise.all(files.map(async file => ({
      name: file.name,
      type: file.type,
      size: file.size,
      data: await file.blob.arrayBuffer(),
    })))
  const storedRecord: StoredTransplantRecord = {
    ...record,
    photos: await storeAttachments(record.photos),
    exams: await storeAttachments(record.exams),
  }
  const database = await openRecordDatabase()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(recordStoreName, 'readwrite')
    transaction.objectStore(recordStoreName).put(storedRecord)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Nao foi possivel salvar o prontuario.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('O salvamento do prontuario foi cancelado.'))
    }
  })
}

async function deleteTransplantRecord(patientId: number) {
  const database = await openRecordDatabase()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(recordStoreName, 'readwrite')
    transaction.objectStore(recordStoreName).delete(patientId)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Não foi possível remover o prontuário local.')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('A remoção do prontuário foi cancelada.')) }
  })
}

async function attachmentFromFile(file: File): Promise<RecordAttachment> {
  const contents = await file.arrayBuffer()
  const blob = new Blob([contents], { type: file.type })
  return { name: file.name, type: file.type, size: blob.size, blob, previewUrl: URL.createObjectURL(blob) }
}

type Appointment = {
  id?: string
  date: string
  time: string
  title: string
  description?: string
  patient: string
  doctor: string
  status: string
  type: AppointmentType
  categoryId?: string
  categoryName?: string
  categoryColor?: string
  times?: AppointmentTimes
  patientPhoto?: string
}

function appointmentCategory(appointment: Appointment, categories: AppointmentCategory[]) {
  const category = categories.find(item => item.id === appointment.categoryId)
  if (category) return category
  if (appointment.categoryName && appointment.categoryColor) {
    return { id: appointment.categoryId ?? appointment.type, name: appointment.categoryName, color: appointment.categoryColor }
  }
  return defaultAppointmentCategories.find(item => item.id === appointment.type) ?? defaultAppointmentCategories[1]
}

function appointmentContact(appointment: Appointment) {
  const hasPatient = appointment.type === 'transplant' && Boolean(appointment.patient.trim())
  return {
    label: hasPatient ? 'Paciente' : 'Responsável',
    name: hasPatient ? appointment.patient : appointment.doctor,
    isPatient: hasPatient,
  }
}

function readImageAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Nao foi possivel carregar a foto selecionada.'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Nao foi possivel carregar a foto selecionada.'))
    reader.readAsDataURL(file)
  })
}

const monthNames = ['Janeiro', 'Fevereiro', 'Marco', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const weekDays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom']

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function Icon({ name, size = 24 }: { name: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  if (name === 'calendar') return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01M16 17h.01"/></svg>
  if (name === 'person') return <svg {...common}><circle cx="12" cy="8" r="4" fill="currentColor" stroke="none"/><path d="M4 21c.6-5 3.2-7 8-7s7.4 2 8 7" fill="currentColor" stroke="none"/></svg>
  if (name === 'search') return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
  if (name === 'edit') return <svg {...common}><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16Z"/></svg>
  if (name === 'trash') return <svg {...common}><path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7"/></svg>
  if (name === 'plus') return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>
  if (name === 'back') return <svg {...common}><path d="m15 18-6-6 6-6M9 12h12"/></svg>
  if (name === 'clock') return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
  if (name === 'folder') return <svg {...common}><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 12v6M9 15h6"/></svg>
  if (name === 'camera') return <svg {...common}><path d="M14.5 5 16 7h3a2 2 0 0 1 2 2v9H3V9a2 2 0 0 1 2-2h3l1.5-2Z"/><circle cx="12" cy="13" r="3"/></svg>
  if (name === 'paper') return <svg {...common}><path d="M6 3h9l4 4v14H6Z"/><path d="M15 3v5h4M9 12h7M9 16h7"/></svg>
  if (name === 'save') return <svg {...common}><path d="M5 3h12l2 2v16H5Z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>
  if (name === 'menu') return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16"/></svg>
  if (name === 'bell') return <svg {...common}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
  if (name === 'check') return <svg {...common}><circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m7.5 12 3 3 6-6" stroke="white"/></svg>
  if (name === 'chart') return <svg {...common}><path d="M5 20v-5M12 20V8M19 20V3"/></svg>
  return <svg {...common}><circle cx="12" cy="12" r="9"/></svg>
}

function HairLogo() {
  return (
    <svg viewBox="0 0 110 85" className="hair-logo" fill="none">
      <path d="M15 70 C5 67 8 53 18 42 C27 30 29 17 34 5 C33 30 23 47 25 62 C27 73 37 75 43 65 C51 50 48 26 58 8 C57 34 50 51 56 65 C61 77 73 74 77 62 C83 43 78 22 89 10 C83 37 88 53 95 65" stroke="white" strokeWidth="3" strokeLinecap="round"/>
      <path d="M14 70 Q28 82 43 68 M56 68 Q68 82 80 66 M80 66 Q90 75 99 65" stroke="white" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  )
}

function Header({ compact = false, profile = false }: { compact?: boolean; profile?: boolean }) {
  const [showNotification, setShowNotification] = useState(false)
  return (
    <>
      <header className={compact ? 'top-header compact' : 'top-header'}>
        <div className="brand">
          <HairLogo />
          <div className="brand-divider" />
          <div className="brand-text">
            <h1>HairCare Pro</h1>
            {compact && <p>Transplante Capilar</p>}
          </div>
        </div>
        <button className={`notification-button ${profile ? 'profile-button' : ''}`} onClick={() => setShowNotification(!showNotification)} aria-label={profile ? 'Perfil' : 'Notificacoes'}>
          <Icon name={profile ? 'person' : 'bell'} size={34}/>
          {!profile && <span className="notification-dot" />}
        </button>
        {showNotification && <div className="notification-popup"><strong>Notificacoes</strong><p>Voce esta em dia com sua agenda.</p></div>}
      </header>
    </>
  )
}

function AgendaScreen({
  appointmentList,
  categories,
  loadingData,
  selectedDate,
  onSelectDate,
  onEdit,
  onCancel,
  onEditCategory,
  onDeleteCategory,
}: {
  appointmentList: Appointment[]
  categories: AppointmentCategory[]
  loadingData: boolean
  selectedDate: Date
  onSelectDate: (date: Date) => void
  onEdit: (appointment: Appointment) => void
  onCancel: (appointment: Appointment) => void
  onEditCategory: (category: AppointmentCategory) => void
  onDeleteCategory: (category: AppointmentCategory) => void
}) {
  const [currentMonth, setCurrentMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const calendarTouchStart = useRef<{ x: number; y: number } | null>(null)
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
  const [editingCategory, setEditingCategory] = useState<AppointmentCategory | null>(null)
  const [categoryNameDraft, setCategoryNameDraft] = useState('')
  const [categoryColorDraft, setCategoryColorDraft] = useState('#7c3aed')
  const [categoryManagementFeedback, setCategoryManagementFeedback] = useState('')
  useEffect(() => {
    if (!selectedAppointment && !editingCategory) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedAppointment(null)
        setEditingCategory(null)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedAppointment, editingCategory])

  function startEditingCategory(category: AppointmentCategory) {
    setEditingCategory(category)
    setCategoryNameDraft(category.name)
    setCategoryColorDraft(category.color)
    setCategoryManagementFeedback('')
  }

  function saveCategoryEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingCategory) return
    try {
      onEditCategory({
        ...editingCategory,
        name: categoryNameDraft.trim(),
        color: categoryColorDraft,
      })
      setEditingCategory(null)
      setCategoryManagementFeedback('')
    } catch (error) {
      setCategoryManagementFeedback(error instanceof Error ? error.message : 'Nao foi possivel editar a legenda.')
    }
  }

  function removeCategory(category: AppointmentCategory) {
    setCategoryManagementFeedback('')
    try {
      onDeleteCategory(category)
    } catch (error) {
      setCategoryManagementFeedback(error instanceof Error ? error.message : 'Nao foi possivel remover a legenda.')
    }
  }
  const year = currentMonth.getFullYear()
  const month = currentMonth.getMonth()
  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const previousMonthDays = new Date(year, month, 0).getDate()
  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const dayNumber = index - startOffset + 1
    if (dayNumber <= 0) return { date: new Date(year, month - 1, previousMonthDays + dayNumber), outside: true }
    if (dayNumber > daysInMonth) return { date: new Date(year, month + 1, dayNumber - daysInMonth), outside: true }
    return { date: new Date(year, month, dayNumber), outside: false }
  }).filter((_, index) => index < 35)

  const selectedKey = dateKey(selectedDate)
  const selectedAppointments = appointmentList.filter(item => item.date === selectedKey)
  const selectedCategory = selectedAppointment ? appointmentCategory(selectedAppointment, categories) : null
  const selectedContact = selectedAppointment ? appointmentContact(selectedAppointment) : null
  const weekday = ['Domingo', 'Segunda-feira', 'Terca-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sabado'][selectedDate.getDay()]

  function startCalendarSwipe(event: React.TouchEvent<HTMLElement>) {
    const touch = event.touches[0]
    calendarTouchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null
  }

  function finishCalendarSwipe(event: React.TouchEvent<HTMLElement>) {
    const start = calendarTouchStart.current
    const touch = event.changedTouches[0]
    calendarTouchStart.current = null
    if (!start || !touch) return
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (Math.abs(deltaX) < 55 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return
    setCurrentMonth(monthDate => new Date(monthDate.getFullYear(), monthDate.getMonth() + (deltaX < 0 ? 1 : -1), 1))
  }

  return (
    <>
      <Header compact />
      <main className="agenda-main">
        <section className="page-title">
          <span className="title-icon"><Icon name="calendar" size={48}/></span>
          <div><h2>Agenda</h2><p>Visualize os pacientes do mes</p></div>
        </section>
        <section className="month-navigation">
          <button onClick={() => setCurrentMonth(new Date(year, month - 1, 1))} aria-label="Mes anterior">‹</button>
          <h3>{monthNames[month]} {year}<span>⌄</span></h3>
          <button onClick={() => setCurrentMonth(new Date(year, month + 1, 1))} aria-label="Proximo mes">›</button>
        </section>
        <section className="calendar-grid" onTouchStart={startCalendarSwipe} onTouchEnd={finishCalendarSwipe} onTouchCancel={() => { calendarTouchStart.current = null }}>
          {weekDays.map(day => <div className="weekday" key={day}>{day}</div>)}
          {calendarDays.map(({ date, outside }) => {
            const key = dateKey(date)
            const events = appointmentList.filter(item => item.date === key)
            const selected = key === selectedKey
            return (
              <button key={key} className={`calendar-day ${outside ? 'outside' : ''} ${selected ? 'selected' : ''}`}
                onClick={() => { onSelectDate(date); setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1)) }}>
                <span>{date.getDate()}</span>
                {events.length > 0 && <div className="day-dots">{events.map((event, index) => {
                  const category = appointmentCategory(event, categories)
                  return <i key={`${category.id}-${index}`} className="dot" style={{ backgroundColor: category.color }} title={category.name} />
                })}</div>}
              </button>
            )
          })}
        </section>
        <section className="calendar-legend" aria-label="Legenda dos eventos">
          <div className="calendar-legend-heading">
            <strong>Legenda do calendário</strong>
            <span>As cores dos pontos indicam o tipo de evento</span>
          </div>
          <div className="calendar-legend-items">
            {categories.map(category => {
              const isCustomCategory = !defaultAppointmentCategories.some(item => item.id === category.id)
              return <div className="calendar-legend-item" key={category.id}>
                <i className="dot" style={{ backgroundColor: category.color }} />
                <span className="calendar-legend-name">{category.name}</span>
                {isCustomCategory && (
                  <span className="calendar-legend-actions">
                    <button type="button" aria-label={`Editar legenda ${category.name}`} onClick={() => startEditingCategory(category)}>
                      <Icon name="edit" size={16}/>
                    </button>
                    <button type="button" aria-label={`Remover legenda ${category.name}`} onClick={() => removeCategory(category)}>
                      <Icon name="trash" size={16}/>
                    </button>
                  </span>
                )}
              </div>
            })}
          </div>
          {categoryManagementFeedback && !editingCategory && <p className="category-management-feedback" role="alert">{categoryManagementFeedback}</p>}
        </section>
        {selectedAppointments.length > 0 ? (
          <section className="appointment-list">
            <div className="appointment-list-heading">
              <div>
                <h3>Eventos do dia</h3>
                <p>{weekday}, {selectedDate.getDate()} de {monthNames[selectedDate.getMonth()]}</p>
              </div>
              <span className="appointment-count">
                {selectedAppointments.length} {selectedAppointments.length === 1 ? 'evento' : 'eventos'}
              </span>
            </div>
            {selectedAppointments.map((appointment, index) => {
              const category = appointmentCategory(appointment, categories)
              const contact = appointmentContact(appointment)
              return <article className="patient-card appointment-card" key={index}>
                <button
                  className="appointment-card-main"
                  type="button"
                  aria-label={`Ver detalhes de ${appointment.title} para ${contact.name}`}
                  onClick={() => setSelectedAppointment(appointment)}
                >
                  <span className="appointment-time"><strong>{appointment.time}</strong><span>Horário</span></span>
                  <span className="appointment-info">
                    <span className="appointment-title">{appointment.title}</span>
                    <span className="appointment-patient">
                      <span className="patient-avatar">
                        {contact.isPatient && appointment.patientPhoto
                          ? <img src={appointment.patientPhoto} alt="" />
                          : contact.name.charAt(0)}
                      </span>
                      <span className="patient-info">
                        <span className="patient-name">{contact.name}</span>
                        <span className="patient-description">{appointment.description || (contact.isPatient ? appointment.doctor : 'Responsável pelo evento')}</span>
                      </span>
                    </span>
                    <span className="appointment-badges">
                      <span className="status">{appointment.status}</span>
                      <span className="appointment-category">
                        <i className="dot" style={{ backgroundColor: category.color }} />
                        {category.name}
                      </span>
                    </span>
                  </span>
                </button>
                <button className="appointment-card-edit" type="button" aria-label={`Editar ${appointment.title}`} onClick={() => onEdit(appointment)}>
                  <Icon name="edit" size={18}/><span>Editar</span>
                </button>
              </article>
            })}
          </section>
        ) : (
          <section className="day-summary">
            <span className="summary-icon"><Icon name="calendar" size={28}/></span>
            <div className="summary-text"><h3>{weekday}, {selectedDate.getDate()} de {monthNames[selectedDate.getMonth()]}</h3><p>{loadingData ? 'Carregando eventos...' : 'Nenhum evento agendado neste dia'}</p></div>
          </section>
        )}
        {editingCategory && (
          <div className="dialog-backdrop" onClick={() => setEditingCategory(null)}>
            <section
              className="category-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="category-dialog-title"
              onClick={event => event.stopPropagation()}
            >
              <button className="appointment-dialog-close" type="button" aria-label="Fechar edição da legenda" onClick={() => setEditingCategory(null)}>×</button>
              <small>PERSONALIZAR CATEGORIA</small>
              <h2 id="category-dialog-title">Editar legenda</h2>
              <form onSubmit={saveCategoryEdit}>
                <label className="category-dialog-field">
                  Nome da legenda
                  <input value={categoryNameDraft} onChange={event => setCategoryNameDraft(event.target.value)} maxLength={40} required autoFocus />
                </label>
                <label className="category-dialog-color">
                  Cor da legenda
                  <input type="color" value={categoryColorDraft} onChange={event => setCategoryColorDraft(event.target.value)} />
                  <span>{categoryColorDraft.toUpperCase()}</span>
                </label>
                {categoryManagementFeedback && <p className="category-management-feedback" role="alert">{categoryManagementFeedback}</p>}
                <div className="category-dialog-actions">
                  <button type="button" className="category-dialog-cancel" onClick={() => setEditingCategory(null)}>Cancelar</button>
                  <button type="submit" className="category-dialog-save">Salvar</button>
                </div>
              </form>
            </section>
          </div>
        )}
        {selectedAppointment && (
          <div className="dialog-backdrop" onClick={() => setSelectedAppointment(null)}>
            <section
              className="appointment-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="appointment-dialog-title"
              onClick={event => event.stopPropagation()}
            >
              <button className="appointment-dialog-close" type="button" aria-label="Fechar detalhes" onClick={() => setSelectedAppointment(null)}>×</button>
              <small>DETALHES DO EVENTO</small>
              <h2 id="appointment-dialog-title">{selectedAppointment.title}</h2>
              <div className="appointment-profile">
                <span className="appointment-profile-avatar">
                  {selectedContact?.isPatient && selectedAppointment.patientPhoto
                    ? <img src={selectedAppointment.patientPhoto} alt="" />
                    : selectedContact?.name.charAt(0)}
                </span>
                <span><small>{selectedContact?.label}</small><strong>{selectedContact?.name}</strong></span>
              </div>
              <dl className="appointment-details">
                <div><dt>Data</dt><dd>{new Date(`${selectedAppointment.date}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</dd></div>
                <div><dt>Horário</dt><dd>{selectedAppointment.time}</dd></div>
                <div><dt>Status</dt><dd>{selectedAppointment.status}</dd></div>
                {selectedCategory && <div><dt>Tipo</dt><dd className="appointment-category-value"><i className="dot" style={{ backgroundColor: selectedCategory.color }} />{selectedCategory.name}</dd></div>}
              </dl>
              {selectedAppointment.type === 'transplant' && (
                <>
                  <h3 className="appointment-times-title">Controle de Horários</h3>
                  <dl className="appointment-details appointment-times">
                    <div><dt>IA — Início da Anestesia</dt><dd>{selectedAppointment.times?.ia || '—'}</dd></div>
                    <div><dt>TA — Término da Anestesia</dt><dd>{selectedAppointment.times?.ta || '—'}</dd></div>
                    <div><dt>I PRÉ — Início das Pré-incisões</dt><dd>{selectedAppointment.times?.preStart || '—'}</dd></div>
                    <div><dt>T PRÉ — Término das Pré-incisões</dt><dd>{selectedAppointment.times?.preEnd || '—'}</dd></div>
                    <div><dt>I EXT — Início da Extração</dt><dd>{selectedAppointment.times?.extStart || '—'}</dd></div>
                    <div><dt>T EXT — Término da Extração</dt><dd>{selectedAppointment.times?.extEnd || '—'}</dd></div>
                    <div><dt>I IMP — Início da Implantação</dt><dd>{selectedAppointment.times?.impStart || '—'}</dd></div>
                    <div><dt>T IMP — Término da Implantação</dt><dd>{selectedAppointment.times?.impEnd || '—'}</dd></div>
                  </dl>
                </>
              )}
              {selectedAppointment.description && <p className="appointment-description">{selectedAppointment.description}</p>}
              <div className="appointment-dialog-actions">
                <button type="button" className="appointment-edit-button" onClick={() => onEdit(selectedAppointment)}>Editar</button>
                <button type="button" className="appointment-cancel-button" onClick={() => {
                  if (window.confirm(`Deseja cancelar o evento "${selectedAppointment.title}"?`)) {
                    onCancel(selectedAppointment)
                    setSelectedAppointment(null)
                  }
                }}>Cancelar evento</button>
              </div>
            </section>
          </div>
        )}
      </main>
    </>
  )
}

function ScheduleScreen({
  initialDate,
  initialAppointment,
  categories,
  categoryStorageError,
  onCreateCategory,
  onSave,
}: {
  initialDate: string
  initialAppointment?: Appointment
  categories: AppointmentCategory[]
  categoryStorageError: string
  onCreateCategory: (name: string) => AppointmentCategory
  onSave: (appointment: Appointment) => Promise<void>
}) {
  const [patient, setPatient] = useState(initialAppointment?.type === 'transplant' ? initialAppointment.patient : '')
  const [responsible, setResponsible] = useState(initialAppointment?.doctor ?? 'Dr. Ricardo Almeida')
  const [patientPhoto, setPatientPhoto] = useState(initialAppointment?.patientPhoto ?? '')
  const [photoError, setPhotoError] = useState('')
  const [date, setDate] = useState(initialAppointment?.date ?? initialDate)
  const [title, setTitle] = useState(initialAppointment?.title ?? '')
  const [description, setDescription] = useState(initialAppointment?.description ?? '')
  const [eventStart, setEventStart] = useState(initialAppointment?.time ?? '08:00')
  const [times, setTimes] = useState<AppointmentTimes>({ ia: '08:00', ta: '10:00', preStart: '10:15', preEnd: '10:45', extStart: '', extEnd: '', impStart: '', impEnd: '', ...initialAppointment?.times })
  const [categoryId, setCategoryId] = useState(initialAppointment?.categoryId ?? initialAppointment?.type ?? 'transplant')
  const [newCategoryName, setNewCategoryName] = useState('')
  const [showNewCategory, setShowNewCategory] = useState(false)
  const [categoryFeedback, setCategoryFeedback] = useState('')
  const [savingAppointment, setSavingAppointment] = useState(false)
  const [saveError, setSaveError] = useState('')
  const selectedCategory = categories.find(category => category.id === categoryId) ?? defaultAppointmentCategories[0]
  const timeFields = [
    ['ia', 'IA', 'Inicio da Anestesia'], ['ta', 'TA', 'Termino da Anestesia'],
    ['preStart', 'I PRÉ', 'Início das Pré-incisões'], ['preEnd', 'T PRÉ', 'Término das Pré-incisões'],
    ['extStart', 'I EXT', 'Início da Extração'], ['extEnd', 'T EXT', 'Término da Extração'],
    ['impStart', 'I IMP', 'Início da Implantação'], ['impEnd', 'T IMP', 'Término da Implantação'],
  ] as const

  function addCategory() {
    try {
      const category = onCreateCategory(newCategoryName)
      setCategoryId(category.id)
      setNewCategoryName('')
      setShowNewCategory(false)
      setCategoryFeedback(`Categoria "${category.name}" criada com uma cor automatica.`)
    } catch (error) {
      setCategoryFeedback(`Erro ao criar categoria: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
    }
  }

  return (
    <>
      <Header />
      <main className="form-main">
        <form className="form-card schedule-card" onSubmit={async event => {
          event.preventDefault()
          const type: AppointmentType = selectedCategory.id === 'transplant'
            ? 'transplant'
            : selectedCategory.id === 'care' ? 'care' : 'custom'
          setSavingAppointment(true)
          setSaveError('')
          try {
            await onSave({
              date,
              time: eventStart,
              title: title.trim(),
              description: description.trim(),
              patient: type === 'transplant' ? patient.trim() : '',
              doctor: type === 'transplant' ? 'Dr. Ricardo Almeida' : responsible.trim(),
              status: 'Agendado',
              type,
              categoryId: selectedCategory.id,
              categoryName: selectedCategory.name,
              categoryColor: selectedCategory.color,
              times: type === 'transplant' ? times : undefined,
              patientPhoto: type === 'transplant' ? patientPhoto || undefined : undefined,
            })
          } catch (error) {
            setSaveError(`Erro ao salvar agendamento: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
          } finally {
            setSavingAppointment(false)
          }
        }}>
          <div className="form-heading">
            <span className="heading-icon"><Icon name="calendar" size={56}/></span>
            <div><small>AGENDA</small><h2>{initialAppointment ? 'Editar Agendamento' : 'Agendar Evento'}</h2><p>Informe os detalhes do evento.</p></div>
          </div>
          <label className="field-label"><span>Titulo do assunto</span>
            <div className="input-wrap"><input value={title} onChange={event => setTitle(event.target.value)} placeholder="Ex.: Transplante capilar" required /></div>
          </label>
          <label className="field-label"><span>Descricao</span>
            <div className="textarea-wrap"><textarea value={description} onChange={event => setDescription(event.target.value)} placeholder="Descreva os detalhes do procedimento" rows={3} required /></div>
          </label>
          <label className="field-label"><span>Categoria do Evento</span>
            <div className="select-wrap category-select-wrap">
              <i className="category-color-dot" style={{ backgroundColor: selectedCategory.color }} />
              <select value={categoryId} onChange={event => setCategoryId(event.target.value)}>
                {categories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
              </select>
            </div>
          </label>
          <button className="category-create-toggle" type="button" onClick={() => {
            setShowNewCategory(current => !current)
            setCategoryFeedback('')
          }}>{showNewCategory ? 'Fechar nova categoria' : '+ Criar categoria'}</button>
          {showNewCategory && (
            <div className="custom-category-form">
              <label className="field-label" htmlFor="new-event-category">Nome da nova categoria
                <input id="new-event-category" value={newCategoryName} onChange={event => setNewCategoryName(event.target.value)} placeholder="Ex.: Consulta de retorno" />
              </label>
              <button className="category-create-button" type="button" onClick={addCategory}>Adicionar categoria</button>
            </div>
          )}
          {categoryStorageError && <p className="category-feedback error" role="alert">{categoryStorageError}</p>}
          {categoryFeedback && <p className={`category-feedback ${categoryFeedback.startsWith('Erro') ? 'error' : 'success'}`} role="status">{categoryFeedback}</p>}
          <label className="field-label"><span><Icon name="person" size={22}/>{selectedCategory.id === 'transplant' ? ' Nome do Paciente (opcional)' : ' Responsável'}</span>
            <div className="input-wrap"><input type="text" value={selectedCategory.id === 'transplant' ? patient : responsible} onChange={event => {
              if (selectedCategory.id === 'transplant') {
                setPatient(event.target.value)
                if (!event.target.value.trim()) setPatientPhoto('')
              } else {
                setResponsible(event.target.value)
              }
            }} placeholder={selectedCategory.id === 'transplant' ? 'Digite o nome do paciente, se houver' : 'Digite o nome do responsável'} required={selectedCategory.id !== 'transplant'} /></div>
          </label>
          {selectedCategory.id === 'transplant' && patient.trim() && <section className="patient-photo-field" aria-label="Foto de perfil do paciente">
            <span className="patient-photo-preview">
              {patientPhoto ? <img src={patientPhoto} alt={`Foto de ${patient || 'paciente'}`} /> : <Icon name="camera" size={26}/>}
            </span>
            <div className="patient-photo-copy">
              <strong>Foto de perfil</strong>
              <span>Opcional · aparece no cartão e nos detalhes</span>
            </div>
            <div className="patient-photo-actions">
              <label className="patient-photo-upload">
                <Icon name="camera" size={18}/>{patientPhoto ? 'Trocar' : 'Adicionar'}
                <input type="file" accept="image/*" aria-label="Selecionar foto de perfil do paciente" onChange={async event => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (!file) return
                  if (!file.type.startsWith('image/')) {
                    setPhotoError('Selecione um arquivo de imagem.')
                    return
                  }
                  try {
                    setPatientPhoto(await readImageAsDataUrl(file))
                    setPhotoError('')
                  } catch (error) {
                    setPhotoError(`Erro ao carregar foto: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
                  }
                }} />
              </label>
              {patientPhoto && <button className="patient-photo-remove" type="button" onClick={() => {
                setPatientPhoto('')
                setPhotoError('')
              }}>Remover</button>}
            </div>
            {photoError && <p className="patient-photo-error" role="alert">{photoError}</p>}
          </section>}
            {saveError && <p className="category-feedback error" role="alert">{saveError}</p>}
          <label className="field-label"><span><Icon name="calendar" size={22}/> Data do Evento</span>
            <div className="input-wrap"><input type="date" value={date} onChange={event => setDate(event.target.value)} required /></div>
          </label>
          <label className="field-label"><span><Icon name="clock" size={22}/> Horario do Evento</span>
            <div className="input-wrap"><input type="time" value={eventStart} onChange={event => setEventStart(event.target.value)} required /></div>
          </label>
          {selectedCategory.id === 'transplant' && (
            <>
              <h3 className="control-title"><Icon name="clock" size={26}/> Controle de Horarios</h3>
              <div className="time-grid">
                {timeFields.map(([key, title, subtitle]) => (
                  <label className="time-card" key={key}>
                    <strong>{title}</strong><span>{subtitle}</span>
                    <span className="time-input"><Icon name="clock" size={22}/><input type="time" value={times[key]} onChange={event => setTimes({ ...times, [key]: event.target.value })}/></span>
                  </label>
                ))}
              </div>
            </>
          )}
          <button className="primary-button" type="submit" disabled={savingAppointment}>
            <Icon name="calendar" size={28}/>{savingAppointment ? 'Salvando...' : initialAppointment ? 'Salvar Alterações' : 'Salvar Agendamento'}
          </button>
        </form>
      </main>
    </>
  )
}

function RecordScreen({
  patientId,
  patientName,
  isNewPatient,
  returnToPatientList,
  initialCategoryId,
  initialTimes,
  onPatientNameChange,
  onSave,
  onBack,
}: {
  patientId: number
  patientName: string
  isNewPatient: boolean
  returnToPatientList: boolean
  initialCategoryId?: string
  initialTimes?: AppointmentTimes
  onPatientNameChange: (name: string) => void
  onSave: (record: TransplantRecord) => Promise<void>
  onBack: () => void
}) {
  const [categoryId, setCategoryId] = useState(initialCategoryId)
  const [responsible, setResponsible] = useState('')
  const [times, setTimes] = useState<AppointmentTimes>({ ia: '', ta: '', preStart: '', preEnd: '', extStart: '', extEnd: '', impStart: '', impEnd: '' })
  const [regions, setRegions] = useState({ right: '800', left: '800', medium: '1.000', crown: '600' })
  const [photos, setPhotos] = useState<RecordAttachment[]>([])
  const [exams, setExams] = useState<RecordAttachment[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const previewUrls = useRef(new Set<string>())

  const registerPreviewUrl = useCallback((file: RecordAttachment) => {
    if (file.previewUrl) previewUrls.current.add(file.previewUrl)
    return file
  }, [])

  async function handleFilesSelected(files: File[], target: 'photos' | 'exams') {
    const isAllowed = (file: File) => {
      const extension = file.name.split('.').pop()?.toLocaleLowerCase('en-US')
      if (target === 'photos') return file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif'].includes(extension ?? '')
      return file.type.startsWith('image/')
        || file.type === 'application/pdf'
        || ['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx'].includes(extension ?? '')
    }

    if (!files.every(isAllowed)) {
      setFeedback(target === 'photos'
        ? 'Selecione apenas arquivos de imagem para as fotos do paciente.'
        : 'Os exames aceitam arquivos PDF, imagens ou documentos Word.')
      return
    }

    const attachments: RecordAttachment[] = []
    try {
      for (const file of files) attachments.push(registerPreviewUrl(await attachmentFromFile(file)))
      if (target === 'photos') setPhotos(current => [...current, ...attachments])
      else setExams(current => [...current, ...attachments])
      setFeedback('')
    } catch (error) {
      attachments.forEach(file => {
        if (!file.previewUrl) return
        URL.revokeObjectURL(file.previewUrl)
        previewUrls.current.delete(file.previewUrl)
      })
      setFeedback(`Erro ao selecionar arquivos: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
    }
  }

  useEffect(() => {
    let active = true
    loadTransplantRecord(patientId).then(record => {
      if (!active) return
      setCategoryId(initialCategoryId ?? record?.categoryId ?? 'transplant')
      setResponsible(record?.responsible ?? '')
      setTimes({ ia: '', ta: '', preStart: '', preEnd: '', extStart: '', extEnd: '', impStart: '', impEnd: '', ...initialTimes, ...record?.times })
      setRegions(record?.regions ?? { right: '800', left: '800', medium: '1.000', crown: '600' })
      setPhotos((record?.photos ?? []).map(file => registerPreviewUrl({ ...file, previewUrl: URL.createObjectURL(file.blob) })))
      setExams((record?.exams ?? []).map(file => registerPreviewUrl({ ...file, previewUrl: URL.createObjectURL(file.blob) })))
      setLoading(false)
    }).catch(error => {
      if (!active) return
      setLoading(false)
      setFeedback(`Erro ao carregar o prontuario: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
    })
    return () => { active = false }
  }, [patientId, initialCategoryId, initialTimes, registerPreviewUrl])

  useEffect(() => () => {
    previewUrls.current.forEach(url => URL.revokeObjectURL(url))
    previewUrls.current.clear()
  }, [])

  const total = Object.values(regions).reduce((sum, value) => sum + Number(value.replace('.', '').replace(',', '.')) || 0, 0)
  const regionFields = [
    ['right', 'Recesso Lateral Direito', '/capilar-right.svg'],
    ['left', 'Recesso Lateral Esquerdo', '/capilar-left.svg'],
    ['medium', 'Scalp Medio', '/capilar-medium.svg'],
    ['crown', 'Coroa', '/capilar-crown.svg'],
  ] as const
  return (
    <>
      <Header />
      <main className="form-main record-main">
        <section className="form-card record-card">
          <button className="record-back-button" type="button" onClick={onBack}>
            <Icon name="back" size={20}/>{isNewPatient || returnToPatientList ? 'Voltar para pacientes' : 'Voltar ao prontuário do paciente'}
          </button>
          <div className="form-heading">
            <span className="heading-icon"><Icon name="folder" size={56}/></span>
            <div><small>PRONTUARIO</small><h2>{categoryId === 'transplant' ? 'Registro do Transplante' : 'Registro do Trabalho'}</h2><p>{categoryId === 'transplant' ? 'Informe a distribuição dos folículos implantados.' : 'Anexe fotos e exames e informe o responsável pelo trabalho.'}</p></div>
          </div>
          <label className="field-label"><span><Icon name="person" size={22}/> Paciente</span>
            <div className="select-wrap patient-wrap"><input value={patientName} readOnly={!isNewPatient} onChange={event => onPatientNameChange(event.target.value)} placeholder="Digite o nome do paciente" aria-label="Paciente selecionado"/></div>
          </label>
          <UploadRow
            icon="camera"
            title="Fotos do Paciente"
            text="Adicione fotos do paciente"
            detail="Fotos antes e depois do procedimento"
            actions={[{ label: 'Selecionar Fotos', accept: 'image/*' }]}
            files={photos}
            onFilesSelected={files => handleFilesSelected(files, 'photos')}
            onRemove={index => setPhotos(current => {
              const removed = current[index]
              if (removed?.previewUrl) {
                URL.revokeObjectURL(removed.previewUrl)
                previewUrls.current.delete(removed.previewUrl)
              }
              return current.filter((_, fileIndex) => fileIndex !== index)
            })}
          />
          <UploadRow
            icon="paper"
            title="Exames do Paciente"
            text="Anexe os exames"
            detail="PDF, imagens ou documentos Word"
            actions={[
              { label: 'Selecionar PDF', accept: 'application/pdf,.pdf' },
              { label: 'Outros arquivos', accept: 'image/*,.doc,.docx' },
            ]}
            files={exams}
            onFilesSelected={files => handleFilesSelected(files, 'exams')}
            onRemove={index => setExams(current => {
              const removed = current[index]
              if (removed?.previewUrl) {
                URL.revokeObjectURL(removed.previewUrl)
                previewUrls.current.delete(removed.previewUrl)
              }
              return current.filter((_, fileIndex) => fileIndex !== index)
            })}
          />
          {categoryId === 'transplant' ? <>
            <h3 className="regions-title"><Icon name="chart" size={26}/> Regiões Trabalhadas</h3>
            <div className="region-grid">
              {regionFields.map(([key, label]) => (
                <div className="region-row" key={key}>
                  <div className={`region-preview ${key}`}><span/></div>
                  <strong>{label}</strong>
                  <input value={regions[key]} onChange={event => setRegions({ ...regions, [key]: event.target.value })} inputMode="numeric"/>
                </div>
              ))}
            </div>
            <div className="total-card"><span className="total-check"><Icon name="check" size={44}/></span><div><strong>Total de Folículos Implantados</strong><b>{total.toLocaleString('pt-BR')}</b></div></div>
          </> : <label className="field-label"><span>Responsável pelo trabalho</span>
            <div className="input-wrap"><input value={responsible} onChange={event => setResponsible(event.target.value)} placeholder="Nome do responsável" /></div>
          </label>}
          {feedback && <p className={`record-feedback ${feedback.startsWith('Erro') ? 'error' : 'success'}`} role="status">{feedback}</p>}
          <button className="primary-button" disabled={loading || saving} onClick={async () => {
            if (isNewPatient && !patientName.trim()) {
              setFeedback('Informe o nome do paciente antes de salvar.')
              return
            }
            setSaving(true)
            setFeedback('')
            try {
              await onSave({
                patientId,
                categoryId,
                times: categoryId === 'transplant' ? times : undefined,
                responsible: categoryId === 'transplant' ? undefined : responsible.trim(),
                regions,
                photos,
                exams,
                updatedAt: new Date().toISOString(),
              })
              setFeedback('Prontuario salvo neste navegador.')
            } catch (error) {
              setFeedback(`Erro ao salvar o prontuario: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
            } finally {
              setSaving(false)
            }
          }}><Icon name="save" size={28}/>{loading ? 'Carregando...' : saving ? 'Salvando...' : 'Salvar no Prontuario'}</button>
        </section>
      </main>
    </>
  )
}

function PatientsScreen({
  patients,
  loadingData,
  onOpen,
  onAdd,
  onEdit,
  onDelete,
}: {
  patients: Patient[]
  loadingData: boolean
  onOpen: (patient: Patient) => void
  onAdd: () => void
  onEdit: (patient: Patient) => void
  onDelete: (patient: Patient) => void
}) {
  const [query, setQuery] = useState('')
  const filteredPatients = patients.filter(patient => patient.name.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')))
  return (
    <>
      <Header profile />
      <main className="patients-main">
        <section className="page-title">
          <span className="title-icon"><Icon name="folder" size={48}/></span>
          <div><h2>Prontuário</h2><p>Pacientes cadastrados no sistema</p></div>
        </section>
        <label className="patient-search">
          <Icon name="search" size={26}/>
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar paciente por nome..." />
        </label>
        <button className="add-patient-button" onClick={onAdd}><Icon name="plus" size={30}/> Adicionar Paciente</button>
        <section className="patients-list" aria-label="Lista de pacientes">
          {filteredPatients.map(patient => (
            <article className="patient-list-card" key={patient.id}>
              <button className="patient-open" onClick={() => onOpen(patient)} aria-label={`Abrir prontuario de ${patient.name}`}>
                <span className="patient-photo">
                  {patient.profilePhoto
                    ? <img src={patient.profilePhoto} alt="" />
                    : patient.name.split(' ').map(part => part[0]).slice(0, 2).join('')}
                </span>
                <span className="patient-details">
                  <strong>{patient.name}</strong>
                  <small><Icon name="folder" size={16}/> Abrir prontuario</small>
                </span>
              </button>
              <div className="patient-actions">
                <button type="button" className="edit-patient" onClick={() => onEdit(patient)} aria-label={`Editar prontuario de ${patient.name}`} title="Editar prontuario">
                  <Icon name="edit" size={22}/>
                </button>
                <button type="button" className="delete-patient" onClick={() => onDelete(patient)} aria-label={`Excluir ${patient.name}`} title="Excluir paciente">
                  <Icon name="trash" size={22}/>
                </button>
              </div>
            </article>
          ))}
          {loadingData && <p className="no-patients" role="status">Carregando pacientes...</p>}
          {!loadingData && filteredPatients.length === 0 && <p className="no-patients">Nenhum paciente encontrado.</p>}
        </section>
        {!loadingData && <div className="patient-count"><Icon name="person" size={24}/> Mostrando {filteredPatients.length ? 1 : 0} a {filteredPatients.length} de {patients.length} pacientes</div>}
      </main>
    </>
  )
}

function PatientRecordDetailsScreen({
  patient,
  categoryId,
  onBack,
  onEdit,
}: {
  patient: Patient
  categoryId?: string
  onBack: () => void
  onEdit: () => void
}) {
  const [record, setRecord] = useState<TransplantRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const previewUrls = useRef<string[]>([])

  useEffect(() => {
    let active = true
    loadTransplantRecord(patient.id).then(savedRecord => {
      if (!active) return
      if (!savedRecord) {
        setRecord(null)
        setLoading(false)
        return
      }
      const withPreview = (file: RecordAttachment): RecordAttachment => {
        const previewUrl = URL.createObjectURL(file.blob)
        previewUrls.current.push(previewUrl)
        return { ...file, previewUrl }
      }
      setRecord({
        ...savedRecord,
        photos: savedRecord.photos.map(withPreview),
        exams: savedRecord.exams.map(withPreview),
      })
      setLoading(false)
    }).catch(loadError => {
      if (!active) return
      setError(`Erro ao carregar o prontuario: ${loadError instanceof Error ? loadError.message : 'erro desconhecido'}`)
      setLoading(false)
    })
    return () => {
      active = false
      previewUrls.current.forEach(url => URL.revokeObjectURL(url))
      previewUrls.current = []
    }
  }, [patient.id])

  const profilePhoto = patient.profilePhoto
    ?? record?.photos.find(file => file.name === 'Foto de perfil')?.previewUrl
  const recordCategoryId = categoryId ?? record?.categoryId ?? 'transplant'
  const regionLabels = [
    ['right', 'Recesso lateral direito'],
    ['left', 'Recesso lateral esquerdo'],
    ['medium', 'Scalp médio'],
    ['crown', 'Coroa'],
  ] as const
  const regionValue = (value: string) => Number(value.replace('.', '').replace(',', '.')) || 0
  const totalFollicles = record
    ? Object.values(record.regions).reduce((sum, value) => sum + regionValue(value), 0)
    : 0

  return (
    <>
      <Header profile />
      <main className="patient-record-main">
        <button className="patient-record-back" type="button" onClick={onBack}>
          <Icon name="back" size={20}/> Voltar para pacientes
        </button>
        <section className="patient-record-header">
          <div className="patient-record-identity">
            <span className="patient-record-avatar">
              {profilePhoto ? <img src={profilePhoto} alt="" /> : patient.name.split(' ').map(part => part[0]).slice(0, 2).join('')}
            </span>
            <div>
              <small>PRONTUÁRIO DO PACIENTE</small>
              <h2>{patient.name}</h2>
              <p>Informações, fotos, exames e procedimentos</p>
            </div>
          </div>
          <button className="patient-record-edit" type="button" onClick={onEdit}>
            <Icon name="edit" size={19}/> {record ? 'Editar prontuário' : 'Criar prontuário'}
          </button>
        </section>

        {loading && <p className="patient-record-message">Carregando prontuário...</p>}
        {error && <p className="patient-record-message error" role="alert">{error}</p>}
        {!loading && !error && !record && (
          <section className="patient-record-empty">
            <Icon name="folder" size={36}/>
            <h3>Nenhum registro salvo ainda</h3>
            <p>Adicione fotos, exames e informações do trabalho neste prontuário.</p>
          </section>
        )}
        {!loading && !error && record && (
          <>
            <section className="patient-record-summary" aria-label="Resumo do prontuário">
              <div><span>Fotos</span><strong>{record.photos.length}</strong></div>
              <div><span>Exames e arquivos</span><strong>{record.exams.length}</strong></div>
              {recordCategoryId === 'transplant' && <div><span>Folículos registrados</span><strong>{totalFollicles.toLocaleString('pt-BR')}</strong></div>}
            </section>

            <section className="patient-record-section">
              <header><div><h3>Fotos do paciente</h3><p>Imagens salvas no prontuário</p></div><span>{record.photos.length}</span></header>
              {record.photos.length > 0 ? (
                <div className="patient-record-photo-grid">
                  {record.photos.map((photo, index) => (
                    <a className="patient-record-photo-card" href={photo.previewUrl} target="_blank" rel="noreferrer" key={`${photo.name}-${index}`}>
                      {photo.type.startsWith('image/')
                        ? <img src={photo.previewUrl} alt={photo.name} />
                        : <span className="patient-record-file-icon"><Icon name="paper" size={28}/></span>}
                      <strong>{photo.name}</strong>
                    </a>
                  ))}
                </div>
              ) : <p className="patient-record-empty-copy">Nenhuma foto salva.</p>}
            </section>

            <section className="patient-record-section">
              <header><div><h3>Exames e arquivos</h3><p>Documentos anexados ao prontuário</p></div><span>{record.exams.length}</span></header>
              {record.exams.length > 0 ? (
                <div className="patient-record-file-list">
                  {record.exams.map((file, index) => (
                    <a className="patient-record-file" href={file.previewUrl} target="_blank" rel="noreferrer" key={`${file.name}-${index}`}>
                      <span className="patient-record-file-icon"><Icon name="paper" size={23}/></span>
                      <span><strong>{file.name}</strong><small>{file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'Arquivo'} · {(file.size / 1024).toFixed(0)} KB</small></span>
                      <Icon name="back" size={18}/>
                    </a>
                  ))}
                </div>
              ) : <p className="patient-record-empty-copy">Nenhum exame ou arquivo salvo.</p>}
            </section>

            {recordCategoryId === 'transplant' && record.times && <section className="patient-record-section">
              <header><div><h3>Controle de Horários</h3><p>Horários do procedimento salvos no prontuário</p></div></header>
              <dl className="appointment-details appointment-times record-times">
                <div><dt>IA — Início da Anestesia</dt><dd>{record.times.ia || '—'}</dd></div>
                <div><dt>TA — Término da Anestesia</dt><dd>{record.times.ta || '—'}</dd></div>
                <div><dt>I PRÉ — Início das Pré-incisões</dt><dd>{record.times.preStart || '—'}</dd></div>
                <div><dt>T PRÉ — Término das Pré-incisões</dt><dd>{record.times.preEnd || '—'}</dd></div>
                <div><dt>I EXT — Início da Extração</dt><dd>{record.times.extStart || '—'}</dd></div>
                <div><dt>T EXT — Término da Extração</dt><dd>{record.times.extEnd || '—'}</dd></div>
                <div><dt>I IMP — Início da Implantação</dt><dd>{record.times.impStart || '—'}</dd></div>
                <div><dt>T IMP — Término da Implantação</dt><dd>{record.times.impEnd || '—'}</dd></div>
              </dl>
            </section>}
            {recordCategoryId !== 'transplant' ? <section className="patient-record-section">
              <header><div><h3>Responsável pelo trabalho</h3><p>Profissional responsável pelo atendimento</p></div></header>
              <p className="patient-record-responsible">{record.responsible || 'Responsável não informado.'}</p>
            </section> : <section className="patient-record-section">
              <header><div><h3>Regiões trabalhadas</h3><p>Distribuição de folículos registrada</p></div></header>
              <div className="patient-record-regions">
                {regionLabels.map(([key, label]) => (
                  <div key={key}><span>{label}</span><strong>{regionValue(record.regions[key]).toLocaleString('pt-BR')} <small>folículos</small></strong></div>
                ))}
              </div>
              <div className="patient-record-total"><span>Total implantado</span><strong>{totalFollicles.toLocaleString('pt-BR')} folículos</strong></div>
            </section>}
          </>
        )}
      </main>
    </>
  )
}

function UploadRow({
  icon,
  title,
  text,
  detail,
  actions,
  files,
  onFilesSelected,
  onRemove,
}: {
  icon: string
  title: string
  text: string
  detail: string
  actions: { label: string; accept: string }[]
  files: RecordAttachment[]
  onFilesSelected: (files: File[]) => void
  onRemove: (index: number) => void
}) {
  return (
    <section className="upload-row">
      <h3><span className="section-icon"><Icon name={icon} size={25}/></span>{title}</h3>
      <div className="upload-content">
        <div className="upload-preview"><Icon name={icon} size={42}/><span>+</span></div>
        <div className="upload-text"><strong>{text}</strong><p>{detail}</p></div>
        <div className="upload-actions">
          {actions.map(action => (
            <label className="upload-button" key={action.label}><Icon name={icon} size={22}/>{action.label}
              <input type="file" accept={action.accept} multiple onChange={event => {
                if (event.currentTarget.files) onFilesSelected(Array.from(event.currentTarget.files))
                event.currentTarget.value = ''
              }} />
            </label>
          ))}
        </div>
      </div>
      {files.length > 0 && <div className="attachment-list">
        {files.map((file, index) => (
          <div className="attachment-item" key={`${file.name}-${index}`}>
            <a className="attachment-open" href={file.previewUrl} target="_blank" rel="noreferrer" aria-label={`Abrir ${file.name}`}>
              {file.type.startsWith('image/') ? <img src={file.previewUrl} alt={`Prévia de ${file.name}`} /> : <span className="attachment-file-icon"><Icon name="paper" size={22}/></span>}
            </a>
            <div className="attachment-meta"><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(0)} KB</small></div>
            <button type="button" onClick={() => onRemove(index)} aria-label={`Remover ${file.name}`}>×</button>
          </div>
        ))}
      </div>}
    </section>
  )
}

function App() {
  const [screen, setScreen] = useState<Screen>('agenda')
  const [appointmentList, setAppointmentList] = useState<Appointment[]>(() => loadCachedList<Appointment>(cachedAppointmentsKey))
  const [appointmentToEdit, setAppointmentToEdit] = useState<Appointment | null>(null)
  const [categoryData, setCategoryData] = useState(loadAppointmentCategories)
  const categories = [...defaultAppointmentCategories, ...categoryData.categories]
  const [agendaDate, setAgendaDate] = useState(() => new Date())
  const [patients, setPatients] = useState<Patient[]>(() => loadCachedList<Patient>(cachedPatientsKey))
  const [loadingAppData, setLoadingAppData] = useState(true)
  const [selectedPatient, setSelectedPatient] = useState<Patient>(() => loadCachedList<Patient>(cachedPatientsKey)[0] ?? { id: 0, name: '' })
  const [isNewPatient, setIsNewPatient] = useState(false)
  const [recordReturnScreen, setRecordReturnScreen] = useState<'patients' | 'patient-detail'>('patients')
  const [apiError, setApiError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      apiRequest<Appointment[]>('/appointments'),
      apiRequest<Patient[]>('/patients'),
    ]).then(([loadedAppointments, loadedPatients]) => {
      if (!active) return
      setAppointmentList(loadedAppointments)
      setPatients(loadedPatients)
      setSelectedPatient(loadedPatients[0] ?? { id: 0, name: '' })
      setApiError('')
      setLoadingAppData(false)
    }).catch(error => {
      if (active) {
        setApiError(`Não foi possível conectar à API: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
        setLoadingAppData(false)
      }
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loadingAppData) return
    cacheList(cachedAppointmentsKey, appointmentList.map(({ patientPhoto: _photo, ...appointment }) => appointment))
    cacheList(cachedPatientsKey, patients.map(({ profilePhoto: _photo, ...patient }) => patient))
  }, [loadingAppData, appointmentList, patients])
  function saveAppointmentCategories(updatedCategories: AppointmentCategory[]) {
    if (categoryData.error) throw new Error(categoryData.error)
    try {
      localStorage.setItem(categoryStoreKey, JSON.stringify(updatedCategories))
    } catch (error) {
      throw new Error(`Nao foi possivel salvar as categorias: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
    }
    setCategoryData({ categories: updatedCategories, error: '' })
  }

  function createAppointmentCategory(name: string) {
    const normalizedName = name.trim()
    if (!normalizedName) throw new Error('Informe o nome da categoria.')
    if (categoryData.error) throw new Error(categoryData.error)
    if (categories.some(category => category.name.toLocaleLowerCase('pt-BR') === normalizedName.toLocaleLowerCase('pt-BR'))) {
      throw new Error('Ja existe uma categoria com esse nome.')
    }

    const availableColor = customCategoryColors.find(color => !categoryData.categories.some(category => category.color === color))
    const color = availableColor ?? customCategoryColors[categoryData.categories.length % customCategoryColors.length]
    const category = {
      id: `custom-${Date.now()}-${categoryData.categories.length + 1}`,
      name: normalizedName,
      color,
    }
    const updatedCategories = [...categoryData.categories, category]
    saveAppointmentCategories(updatedCategories)
    return category
  }

  function updateAppointmentCategory(updatedCategory: AppointmentCategory) {
    if (defaultAppointmentCategories.some(category => category.id === updatedCategory.id)) {
      throw new Error('As legendas padrao nao podem ser editadas.')
    }
    const normalizedName = updatedCategory.name.trim()
    if (!normalizedName) throw new Error('Informe o nome da legenda.')
    if (categories.some(category =>
      category.id !== updatedCategory.id
      && category.name.toLocaleLowerCase('pt-BR') === normalizedName.toLocaleLowerCase('pt-BR'),
    )) {
      throw new Error('Ja existe uma legenda com esse nome.')
    }

    const category = { ...updatedCategory, name: normalizedName }
    saveAppointmentCategories(categoryData.categories.map(item => item.id === category.id ? category : item))
    setAppointmentList(current => current.map(appointment => appointment.categoryId === category.id
      ? { ...appointment, categoryName: category.name, categoryColor: category.color }
      : appointment))
  }

  function deleteAppointmentCategory(category: AppointmentCategory) {
    if (defaultAppointmentCategories.some(item => item.id === category.id)) {
      throw new Error('As legendas padrao nao podem ser removidas.')
    }
    if (appointmentList.some(appointment => appointment.categoryId === category.id)) {
      throw new Error('Edite ou cancele os eventos desta categoria antes de remover a legenda.')
    }
    if (!window.confirm(`Remover a legenda "${category.name}"?`)) return
    saveAppointmentCategories(categoryData.categories.filter(item => item.id !== category.id))
  }

  function openPatient(patient: Patient) {
    setSelectedPatient(patient)
    setIsNewPatient(false)
    setScreen('patient-detail')
  }

  function editPatientRecord(patient: Patient) {
    setSelectedPatient(patient)
    setIsNewPatient(false)
    setRecordReturnScreen('patients')
    setScreen('record')
  }

  function categoryFromPatientEvents(patient: Patient) {
    const patientName = patient.name.trim().toLocaleLowerCase('pt-BR')
    if (!patientName) return undefined
    const latestEvent = appointmentList
      .filter(appointment => appointment.patient.trim().toLocaleLowerCase('pt-BR') === patientName)
      .sort((first, second) => second.date.localeCompare(first.date) || second.time.localeCompare(first.time))[0]
    return latestEvent?.categoryId ?? latestEvent?.type
  }

  function latestAppointmentForPatient(patient: Patient) {
    const patientName = patient.name.trim().toLocaleLowerCase('pt-BR')
    if (!patientName) return undefined
    return appointmentList
      .filter(appointment => appointment.patient.trim().toLocaleLowerCase('pt-BR') === patientName)
      .sort((first, second) => second.date.localeCompare(first.date) || second.time.localeCompare(first.time))[0]
  }

  function startNewRecord() {
    setSelectedPatient({ id: Date.now(), name: '' })
    setIsNewPatient(true)
    setRecordReturnScreen('patients')
    setScreen('record')
  }

  async function saveRecord(record: TransplantRecord) {
    const wasNewPatient = isNewPatient
    if (isNewPatient) {
      const name = selectedPatient.name.trim()
      if (!name) {
        throw new Error('Informe o nome do paciente antes de salvar.')
      }
      const patient = await apiRequest<Patient>('/patients', {
        method: 'POST',
        body: JSON.stringify({ name }),
      })
      await saveTransplantRecord({ ...record, patientId: patient.id })
      setPatients(current => [...current, patient])
      setSelectedPatient(patient)
      setIsNewPatient(false)
    } else {
      await saveTransplantRecord(record)
    }
    setScreen(wasNewPatient ? 'patients' : 'patient-detail')
  }

  const content = screen === 'schedule' ? (
      <ScheduleScreen
        initialDate={dateKey(agendaDate)}
        initialAppointment={appointmentToEdit ?? undefined}
        categories={categories}
        categoryStorageError={categoryData.error}
        onCreateCategory={createAppointmentCategory}
        onSave={async appointment => {
          const savedAppointment = { ...appointment, patient: appointment.patient.trim() }
          const currentPatient = patients.find(patient =>
            savedAppointment.patient && patient.name.trim().toLocaleLowerCase('pt-BR') === savedAppointment.patient.toLocaleLowerCase('pt-BR'),
          )
          let savedPatient: Patient | undefined
          if (savedAppointment.patient) {
            const patientData = {
              name: savedAppointment.patient,
              profilePhoto: savedAppointment.patientPhoto ?? currentPatient?.profilePhoto,
            }
            savedPatient = currentPatient
              ? await apiRequest<Patient>(`/patients/${currentPatient.id}`, { method: 'PUT', body: JSON.stringify(patientData) })
              : await apiRequest<Patient>('/patients', { method: 'POST', body: JSON.stringify(patientData) })
          }
          const appointmentPayload = { ...savedAppointment, patientPhoto: savedPatient?.profilePhoto }
          const storedAppointment = await apiRequest<Appointment>(
            appointmentToEdit?.id ? `/appointments/${appointmentToEdit.id}` : '/appointments',
            { method: appointmentToEdit?.id ? 'PUT' : 'POST', body: JSON.stringify(appointmentPayload) },
          )
          setAppointmentList(current => appointmentToEdit?.id
            ? current.map(item => item.id === appointmentToEdit.id ? storedAppointment : item)
            : [...current, storedAppointment])
          if (savedPatient) {
            const patientToSave = savedPatient
            setPatients(current => current.some(patient => patient.id === patientToSave.id)
              ? current.map(patient => patient.id === patientToSave.id ? patientToSave : patient)
              : [...current, patientToSave])
          }
          setAgendaDate(new Date(`${savedAppointment.date}T12:00:00`))
          setAppointmentToEdit(null)
          setScreen(savedAppointment.patient ? 'patients' : 'agenda')
        }}
      />
    ) : screen === 'patient-detail' ? (
      <PatientRecordDetailsScreen
        key={selectedPatient.id}
        patient={selectedPatient}
        categoryId={categoryFromPatientEvents(selectedPatient)}
        onBack={() => setScreen('patients')}
        onEdit={() => {
          setRecordReturnScreen('patient-detail')
          setScreen('record')
        }}
      />
    ) : screen === 'record' ? (
      <RecordScreen
        key={selectedPatient.id}
        patientId={selectedPatient.id}
        patientName={selectedPatient.name}
        isNewPatient={isNewPatient}
        returnToPatientList={recordReturnScreen === 'patients'}
        initialCategoryId={categoryFromPatientEvents(selectedPatient)}
        initialTimes={latestAppointmentForPatient(selectedPatient)?.times}
        onPatientNameChange={name => setSelectedPatient(current => ({ ...current, name }))}
        onSave={saveRecord}
        onBack={() => setScreen(isNewPatient ? 'patients' : recordReturnScreen)}
      />
    ) : screen === 'patients' ? (
      <PatientsScreen
        patients={patients}
        loadingData={loadingAppData}
        onOpen={openPatient}
        onAdd={startNewRecord}
        onEdit={editPatientRecord}
        onDelete={patient => {
          if (window.confirm(`Deseja excluir ${patient.name} da lista de pacientes?`)) {
            apiRequest(`/patients/${patient.id}`, { method: 'DELETE' }).then(() => {
              setPatients(current => current.filter(item => item.id !== patient.id))
              setApiError('')
            }).catch(error => setApiError(`Não foi possível excluir o paciente: ${error instanceof Error ? error.message : 'erro desconhecido'}`))
          }
        }}
      />
    ) : <AgendaScreen
      appointmentList={appointmentList}
      categories={categories}
      loadingData={loadingAppData}
      selectedDate={agendaDate}
      onSelectDate={setAgendaDate}
      onEdit={appointment => {
        setAppointmentToEdit(appointment)
        setScreen('schedule')
      }}
      onCancel={appointment => {
        if (!appointment.id) return
        const patient = patients.find(item => item.name.trim().toLocaleLowerCase('pt-BR') === appointment.patient.trim().toLocaleLowerCase('pt-BR'))
        apiRequest(`/appointments/${appointment.id}`, { method: 'DELETE' }).then(() => {
          setAppointmentList(current => current.filter(item => item.id !== appointment.id))
          if (!patient) {
            setApiError('')
            return
          }
          return apiRequest(`/patients/${patient.id}`, { method: 'DELETE' }).then(async () => {
            setPatients(current => current.filter(item => item.id !== patient.id))
            await deleteTransplantRecord(patient.id)
            setApiError('')
          })
        }).catch(error => setApiError(`Não foi possível cancelar o evento: ${error instanceof Error ? error.message : 'erro desconhecido'}`))
      }}
      onEditCategory={updateAppointmentCategory}
      onDeleteCategory={deleteAppointmentCategory}
    />

  return (
    <div className="app-shell">
      {apiError && <div className="api-error-banner" role="alert">{apiError}</div>}
      {content}
      <footer className="bottom-navigation">
        <button className={`nav-item ${screen === 'agenda' || screen === 'schedule' ? 'active' : ''}`} onClick={() => setScreen('agenda')}>
          <Icon name="calendar" size={37}/><small>Agenda</small>
        </button>
        <div className="nav-divider" />
        <button className={`nav-item ${screen === 'patients' || screen === 'patient-detail' || screen === 'record' ? 'active' : ''}`} onClick={() => setScreen('patients')}>
          <Icon name="folder" size={37}/><small>Prontuário</small>
        </button>
      </footer>
      {screen === 'agenda' && !appointmentList.some(appointment => appointment.date === dateKey(agendaDate)) && (
        <button className="create-button" onClick={() => {
          setAppointmentToEdit(null)
          setScreen('schedule')
        }}><Icon name="plus" size={28}/> Criar evento</button>
      )}
    </div>
  )
}

export default App
