import { createServer } from 'node:http'
import { MongoClient } from 'mongodb'

const port = Number(process.env.PORT || process.env.API_PORT || 3001)
const host = process.env.API_HOST || '0.0.0.0'
const uri = process.env.MONGODB_URI

if (!uri) {
  console.error('Defina MONGODB_URI no arquivo .env com a connection string do MongoDB Atlas.')
  process.exit(1)
}

const client = new MongoClient(uri)
await client.connect()
const database = client.db(process.env.MONGODB_DB || 'hairclinic')
const patients = database.collection('patients')
const appointments = database.collection('appointments')
await patients.createIndex({ id: 1 }, { unique: true })

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(body))
}

async function readBody(request) {
  let raw = ''
  for await (const chunk of request) {
    raw += chunk
    if (raw.length > 8_000_000) throw Object.assign(new Error('O corpo da requisição excede 8 MB.'), { status: 413 })
  }
  if (!raw) return {}
  try { return JSON.parse(raw) } catch { throw Object.assign(new Error('O corpo da requisição precisa ser JSON válido.'), { status: 400 }) }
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

function exposePatient({ _id, ...patient }) { return patient }
function exposeAppointment({ _id, ...appointment }) { return { ...appointment, id: _id.toString() } }

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    const { pathname } = url
    const method = request.method || 'GET'

    if (pathname === '/api/health' && method === 'GET') {
      return send(response, 200, { status: 'ok', database: 'connected' })
    }

    if (pathname === '/api/patients' && method === 'GET') {
      const list = await patients.find({}).sort({ name: 1 }).toArray()
      return send(response, 200, list.map(exposePatient))
    }
    if (pathname === '/api/patients' && method === 'POST') {
      const body = await readBody(request)
      if (!validPatient(body)) return send(response, 400, { error: 'Informe um nome de paciente válido.' })
      const patient = { id: Date.now() * 1000 + Math.floor(Math.random() * 1000), name: body.name.trim() }
      if (typeof body.profilePhoto === 'string' && body.profilePhoto.startsWith('data:image/')) patient.profilePhoto = body.profilePhoto
      await patients.insertOne(patient)
      return send(response, 201, patient)
    }
    const patientMatch = /^\/api\/patients\/(\d+)$/.exec(pathname)
    if (patientMatch) {
      const id = Number(patientMatch[1])
      if (method === 'PUT') {
        const body = await readBody(request)
        if (!validPatient(body)) return send(response, 400, { error: 'Informe um nome de paciente válido.' })
        const update = { name: body.name.trim() }
        if (typeof body.profilePhoto === 'string') update.profilePhoto = body.profilePhoto
        const result = await patients.findOneAndUpdate({ id }, { $set: update }, { returnDocument: 'after' })
        return result ? send(response, 200, exposePatient(result)) : send(response, 404, { error: 'Paciente não encontrado.' })
      }
      if (method === 'DELETE') {
        const result = await patients.deleteOne({ id })
        return send(response, result.deletedCount ? 200 : 404, result.deletedCount ? { deleted: true } : { error: 'Paciente não encontrado.' })
      }
    }

    if (pathname === '/api/appointments' && method === 'GET') {
      const filter = {}
      const month = url.searchParams.get('month')
      if (month && /^\d{4}-\d{2}$/.test(month)) filter.date = { $regex: `^${month}` }
      const list = await appointments.find(filter).sort({ date: 1, time: 1 }).toArray()
      return send(response, 200, list.map(exposeAppointment))
    }
    if (pathname === '/api/appointments' && method === 'POST') {
      const body = await readBody(request)
      if (!validAppointment(body)) return send(response, 400, { error: 'Informe data, horário, título e paciente válidos.' })
      const appointment = { ...body, date: body.date, time: body.time, title: body.title.trim(), patient: typeof body.patient === 'string' ? body.patient.trim() : '' }
      const result = await appointments.insertOne(appointment)
      return send(response, 201, exposeAppointment({ ...appointment, _id: result.insertedId }))
    }
    const appointmentMatch = /^\/api\/appointments\/([a-f\d]{24})$/i.exec(pathname)
    if (appointmentMatch) {
      const { ObjectId } = await import('mongodb')
      const id = new ObjectId(appointmentMatch[1])
      if (method === 'PUT') {
        const body = await readBody(request)
        if (!validAppointment(body)) return send(response, 400, { error: 'Informe data, horário, título e paciente válidos.' })
        const appointment = { ...body, date: body.date, time: body.time, title: body.title.trim(), patient: typeof body.patient === 'string' ? body.patient.trim() : '' }
        const result = await appointments.findOneAndUpdate({ _id: id }, { $set: appointment }, { returnDocument: 'after' })
        return result ? send(response, 200, exposeAppointment(result)) : send(response, 404, { error: 'Agendamento não encontrado.' })
      }
      if (method === 'DELETE') {
        const result = await appointments.deleteOne({ _id: id })
        return send(response, result.deletedCount ? 200 : 404, result.deletedCount ? { deleted: true } : { error: 'Agendamento não encontrado.' })
      }
    }

    return send(response, 404, { error: 'Rota não encontrada.' })
  } catch (error) {
    console.error(error)
    return send(response, error.status || 500, { error: error.status ? error.message : 'Erro interno na API.' })
  }
})

server.listen(port, host, () => console.log(`HairClinic API disponível em http://${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    server.close()
    await client.close()
    process.exit(0)
  })
}
