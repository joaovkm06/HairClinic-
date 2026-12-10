import { MongoClient, ObjectId } from 'mongodb'

const mongoUri = process.env.MONGODB_URI
let clientPromise

async function database() {
  if (!mongoUri) throw new Error('MONGODB_URI não está configurada.')
  if (!clientPromise) {
    clientPromise = new MongoClient(mongoUri).connect().catch(error => {
      clientPromise = undefined
      throw error
    })
  }
  return (await clientPromise).db(process.env.MONGODB_DB || 'hairclinic')
}

function json(status, body) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

async function readBody(request) {
  const raw = await request.text()
  if (new TextEncoder().encode(raw).byteLength > 8_000_000) {
    throw Object.assign(new Error('O corpo da requisição excede 8 MB.'), { status: 413 })
  }
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw Object.assign(new Error('O corpo da requisição precisa ser JSON válido.'), { status: 400 })
  }
}

function validPatient(body) {
  return typeof body.name === 'string' && body.name.trim().length > 0 && body.name.trim().length <= 160
}

function validAppointment(body) {
  return typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
    && typeof body.time === 'string' && /^\d{2}:\d{2}$/.test(body.time)
    && typeof body.title === 'string' && body.title.trim().length > 0
    && (body.patient === undefined || (typeof body.patient === 'string' && body.patient.trim().length <= 160))
}

export async function handleApiRequest(request) {
  try {
    const url = new URL(request.url)
    const pathname = url.pathname
    const method = request.method
    const db = await database()
    const patients = db.collection('patients')
    const appointments = db.collection('appointments')

    if (pathname === '/api/health' && method === 'GET') {
      return json(200, { status: 'ok', database: 'connected' })
    }

    if (pathname === '/api/patients' && method === 'GET') {
      const list = await patients.find({}).sort({ name: 1 }).toArray()
      return json(200, list.map(({ _id, ...patient }) => patient))
    }
    if (pathname === '/api/patients' && method === 'POST') {
      const body = await readBody(request)
      if (!validPatient(body)) return json(400, { error: 'Informe um nome de paciente válido.' })
      const patient = { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), name: body.name.trim() }
      if (typeof body.profilePhoto === 'string' && body.profilePhoto.startsWith('data:image/')) patient.profilePhoto = body.profilePhoto
      await patients.insertOne(patient)
      return json(201, patient)
    }

    const patientMatch = /^\/api\/patients\/(\d+)$/.exec(pathname)
    if (patientMatch) {
      const id = Number(patientMatch[1])
      if (method === 'PUT') {
        const body = await readBody(request)
        if (!validPatient(body)) return json(400, { error: 'Informe um nome de paciente válido.' })
        const update = { name: body.name.trim() }
        if (typeof body.profilePhoto === 'string') update.profilePhoto = body.profilePhoto
        const result = await patients.findOneAndUpdate({ id }, { $set: update }, { returnDocument: 'after' })
        if (!result) return json(404, { error: 'Paciente não encontrado.' })
        const { _id, ...patient } = result
        return json(200, patient)
      }
      if (method === 'DELETE') {
        const result = await patients.deleteOne({ id })
        return result.deletedCount
          ? json(200, { deleted: true })
          : json(404, { error: 'Paciente não encontrado.' })
      }
    }

    if (pathname === '/api/appointments' && method === 'GET') {
      const filter = {}
      const month = url.searchParams.get('month')
      if (month && /^\d{4}-\d{2}$/.test(month)) filter.date = { $regex: `^${month}` }
      const list = await appointments.find(filter).sort({ date: 1, time: 1 }).toArray()
      return json(200, list.map(({ _id, ...appointment }) => ({ ...appointment, id: _id.toString() })))
    }
    if (pathname === '/api/appointments' && method === 'POST') {
      const body = await readBody(request)
      if (!validAppointment(body)) return json(400, { error: 'Informe data, horário e título válidos.' })
      const appointment = {
        ...body,
        date: body.date,
        time: body.time,
        title: body.title.trim(),
        patient: typeof body.patient === 'string' ? body.patient.trim() : '',
      }
      const result = await appointments.insertOne(appointment)
      return json(201, { ...appointment, id: result.insertedId.toString() })
    }

    const appointmentMatch = /^\/api\/appointments\/([a-f\d]{24})$/i.exec(pathname)
    if (appointmentMatch) {
      const id = new ObjectId(appointmentMatch[1])
      if (method === 'PUT') {
        const body = await readBody(request)
        if (!validAppointment(body)) return json(400, { error: 'Informe data, horário e título válidos.' })
        const appointment = {
          ...body,
          date: body.date,
          time: body.time,
          title: body.title.trim(),
          patient: typeof body.patient === 'string' ? body.patient.trim() : '',
        }
        const result = await appointments.findOneAndUpdate({ _id: id }, { $set: appointment }, { returnDocument: 'after' })
        if (!result) return json(404, { error: 'Agendamento não encontrado.' })
        const { _id, ...savedAppointment } = result
        return json(200, { ...savedAppointment, id: _id.toString() })
      }
      if (method === 'DELETE') {
        const result = await appointments.deleteOne({ _id: id })
        return result.deletedCount
          ? json(200, { deleted: true })
          : json(404, { error: 'Agendamento não encontrado.' })
      }
    }

    return json(404, { error: 'Rota não encontrada.' })
  } catch (error) {
    console.error(error)
    return json(error.status || 500, { error: error.status ? error.message : 'Erro interno na API.' })
  }
}
