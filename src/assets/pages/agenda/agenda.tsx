
import { useState } from 'react'
import './App.css'

type Appointment = {
  time: string
  title: string
  patient: string
  doctor: string
  status: string
  type: 'transplante' | 'curativo'
}

const appointments: Record<string, Appointment[]> = {
  '2025-11-04': [{
    time: '09:00',
    title: 'Início do procedimento',
    patient: 'Carlos Silva',
    doctor: 'Dr. Ricardo Almeida',
    status: 'Agendado',
    type: 'transplante'
  }],
  '2025-11-06': [{
    time: '10:00',
    title: 'Troca de curativo',
    patient: 'Marcos Oliveira',
    doctor: 'Dra. Ana Costa',
    status: 'Agendado',
    type: 'curativo'
  }],
  '2025-11-11': [{
    time: '08:30',
    title: 'Transplante capilar',
    patient: 'Pedro Santos',
    doctor: 'Dr. Ricardo Almeida',
    status: 'Agendado',
    type: 'transplante'
  }],
  '2025-11-14': [{
    time: '14:00',
    title: 'Avaliação do curativo',
    patient: 'Lucas Mendes',
    doctor: 'Dra. Ana Costa',
    status: 'Agendado',
    type: 'curativo'
  }],
  '2025-11-21': [{
    time: '09:00',
    title: 'Início do procedimento',
    patient: 'Carlos Silva',
    doctor: 'Dr. Ricardo Almeida',
    status: 'Agendado',
    type: 'transplante'
  }],
  '2025-11-23': [{
    time: '11:00',
    title: 'Revisão do curativo',
    patient: 'João Pedro',
    doctor: 'Dra. Ana Costa',
    status: 'Agendado',
    type: 'curativo'
  }],
  '2025-11-25': [{
    time: '09:00',
    title: 'Troca de curativo',
    patient: 'Carlos Silva',
    doctor: 'Dr. Ricardo Almeida',
    status: 'Agendado',
    type: 'curativo'
  }],
  '2025-11-29': [{
    time: '08:00',
    title: 'Transplante capilar',
    patient: 'André Souza',
    doctor: 'Dr. Ricardo Almeida',
    status: 'Agendado',
    type: 'transplante'
  }]
}

const monthNames = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril',
  'Maio', 'Junho', 'Julho', 'Agosto',
  'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]

const weekDays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function HairLogo() {
  return (
    <svg viewBox="0 0 110 85" className="hair-logo" fill="none">
      <path d="M15 70 C5 67 8 53 18 42 C27 30 29 17 34 5 C33 30 23 47 25 62 C27 73 37 75 43 65 C51 50 48 26 58 8 C57 34 50 51 56 65 C61 77 73 74 77 62 C83 43 78 22 89 10 C83 37 88 53 95 65" stroke="white" strokeWidth="3" strokeLinecap="round"/>
      <path d="M14 70 Q28 82 43 68 M56 68 Q68 82 80 66 M80 66 Q90 75 99 65" stroke="white" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  )
}

function App() {
  const [currentMonth, setCurrentMonth] = useState(new Date(2025, 10, 1))
  const [selectedDate, setSelectedDate] = useState(new Date(2025, 10, 21))
  const [activeTab, setActiveTab] = useState('Agenda')
  const [notification, setNotification] = useState(false)

  const year = currentMonth.getFullYear()
  const month = currentMonth.getMonth()

  const firstDay = new Date(year, month, 1)
  const startOffset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const previousMonthDays = new Date(year, month, 0).getDate()

  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const dayNumber = index - startOffset + 1
    let date: Date
    let outside = false

    if (dayNumber <= 0) {
      date = new Date(year, month - 1, previousMonthDays + dayNumber)
      outside = true
    } else if (dayNumber > daysInMonth) {
      date = new Date(year, month + 1, dayNumber - daysInMonth)
      outside = true
    } else {
      date = new Date(year, month, dayNumber)
    }

    return { date, outside }
  }).filter((item, index) => index < 35 || item.date.getMonth() === month)

  const selectedKey = dateKey(selectedDate)
  const selectedAppointments = appointments[selectedKey] || []

  const selectedWeekday = [
    'Domingo', 'Segunda-feira', 'Terça-feira',
    'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'
  ][selectedDate.getDay()]

  const selectedMonth = monthNames[selectedDate.getMonth()]

  function changeMonth(amount: number) {
    setCurrentMonth(new Date(year, month + amount, 1))
  }

  function changeSelectedDate(date: Date) {
    setSelectedDate(date)
    if (date.getMonth() !== month || date.getFullYear() !== year) {
      setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1))
    }
  }

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand">
          <HairLogo />
          <div className="brand-divider" />
          <div className="brand-text">
            <h1>HairCare Pro</h1>
            <p>Transplante Capilar</p>
          </div>
        </div>

        <button
          className="notification-button"
          onClick={() => setNotification(!notification)}
          aria-label="Notificações"
        >
          ♧
          <span className="notification-dot" />
        </button>

        {notification && (
          <div className="notification-popup">
            <strong>Notificações</strong>
            <p>Você está em dia com sua agenda.</p>
          </div>
        )}
      </header>

      <main className="main-content">
        <section className="page-title">
          <div className="calendar-icon">▦</div>
          <div>
            <h2>Agenda</h2>
            <p>Visualize os pacientes do mês</p>
          </div>
        </section>

        <section className="calendar-section">
          <div className="month-navigation">
            <button onClick={() => changeMonth(-1)} aria-label="Mês anterior">
              ‹
            </button>

            <h3>
              {monthNames[month]} {year}
              <span className="month-chevron">⌄</span>
            </h3>

            <button onClick={() => changeMonth(1)} aria-label="Próximo mês">
              ›
            </button>
          </div>

          <div className="calendar-grid">
            {weekDays.map(day => (
              <div className="weekday" key={day}>{day}</div>
            ))}

            {calendarDays.map(({ date, outside }) => {
              const key = dateKey(date)
              const events = appointments[key] || []
              const isSelected = key === selectedKey

              return (
                <button
                  key={key}
                  className={`calendar-day ${outside ? 'outside' : ''} ${isSelected ? 'selected' : ''}`}
                  onClick={() => changeSelectedDate(date)}
                >
                  <span>{date.getDate()}</span>
                  <div className="day-dots">
                    {events.some(e => e.type === 'transplante') && (
                      <i className="dot red" />
                    )}
                    {events.some(e => e.type === 'curativo') && (
                      <i className="dot blue" />
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        <div className="legend">
          <span><i className="dot red" /> Transplante</span>
          <span><i className="dot blue" /> Curativo</span>
        </div>

        <section className="day-summary">
          <div className="summary-icon">✓</div>
          <div className="summary-text">
            <h3>
              {selectedWeekday}, {selectedDate.getDate()} de {selectedMonth}
            </h3>
            <p>
              {selectedAppointments.length} paciente(s) agendado(s)
            </p>
          </div>
          <span className="summary-arrow">›</span>
        </section>

        <section className="patient-list">
          {selectedAppointments.length > 0 ? (
            selectedAppointments.map((appointment, index) => (
              <article className="patient-card" key={index}>
                <div className="appointment-time">
                  <strong>{appointment.time}</strong>
                  <p>{appointment.title}</p>
                </div>

                <div className="patient-avatar">
                  {appointment.patient.charAt(0)}
                </div>

                <div className="patient-info">
                  <h3>{appointment.patient}</h3>
                  <p>{appointment.doctor}</p>
                </div>

                <span className="status">{appointment.status}</span>
                <span className="patient-arrow">›</span>
              </article>
            ))
          ) : (
            <div className="empty-day">
              <span>▦</span>
              <strong>Nenhum paciente agendado</strong>
              <p>Não há procedimentos nesta data.</p>
            </div>
          )}
        </section>
      </main>

      <footer className="bottom-navigation">
        <button
          className={activeTab === 'Menu' ? 'nav-item active' : 'nav-item'}
          onClick={() => setActiveTab('Menu')}
        >
          <span className="menu-symbol">☰</span>
          <small>Menu</small>
        </button>

        <div className="nav-divider" />

        <button
          className={activeTab === 'Agenda' ? 'nav-item active' : 'nav-item'}
          onClick={() => setActiveTab('Agenda')}
        >
          <span className="agenda-symbol">▦</span>
          <small>Agenda</small>
        </button>
      </footer>

      <div className="home-indicator" />
    </div>
  )
}

export default App
