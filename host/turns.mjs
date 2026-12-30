import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const refusal = (status, error, state) => ({status, body:{error,state}})
const busy = () => refusal(409, 'Waiting for the current turn to finish.', 'wait')
const uncertain = () => refusal(412, 'Delivery is uncertain. Check the transcript before sending again.', 'review')
const accepted = {status:200, body:{ok:true}}
export function revision(chat) {
  const m = chat.messages
  return m.length + '/' + (m.at(-1)?.id || '')
}

// This database is owned by one gateway process. A restart cannot tell if
// the downstream POST committed. Preserve the reservation across that gap.
export function turnQueue(path, call) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL
    )`)
  db.exec(`CREATE TABLE IF NOT EXISTS text_inputs (
    id TEXT PRIMARY KEY, chat TEXT NOT NULL, message TEXT NOT NULL
  )`)
  const remember = db.prepare('INSERT OR IGNORE INTO text_inputs VALUES (?,?,?)')
  const previousInput = db.prepare('SELECT message FROM text_inputs WHERE id=? AND chat=?')
  const lookup = db.prepare('SELECT * FROM receipts WHERE id=?')
  const reserve = db.prepare("INSERT INTO receipts VALUES (?, ?, 'dispatching')")
  const ack = db.prepare("UPDATE receipts SET state='accepted' WHERE id=?")
  const release = db.prepare('DELETE FROM receipts WHERE id=?')
  const active = new Set()
  async function submit(op) {
    const {id, chatId, input, base, previous = null} = op ?? {}
    if ((previous!==null && !uuid.test(previous)) || !uuid.test(id) || typeof chatId !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(chatId)
        || !input || typeof input.type !== 'string' || (base !== null && typeof base !== 'string')) {
      return refusal(400, 'Invalid queued turn.', 'review')
    }
    const digest = createHash('sha256').update(JSON.stringify({chatId,input,base,...(previous?{previous}:{})})).digest('hex')
    if (active.has(chatId)) return busy()
    const receipt = lookup.get(id)
    if (receipt) {
      if (receipt.digest !== digest) return refusal(422,'This request ID already belongs to another turn.', 'review')
      return receipt.state === 'accepted' ? accepted : uncertain()
    }
    active.add(chatId)
    try {
      const check = await call('/api/chats/'+chatId)
      if (check.status === 404) return refusal(404, 'Session deleted. Your reply is still on this device.', 'review')
      if (!check.ok) return refusal(503, 'Waiting for Harness Pocket.', 'wait')
      const chat = await check.json()
      if (chat.turnInFlight || chat.compacting) return busy()
      // A sequence of replies composed offline can advance through its own
      // tutor responses. Never rebase over another learner's intervention.
      let consecutive = false
      if (previous && input.type==='text') {
        const anchor=previousInput.get(previous,chatId)?.message
        const at=anchor ? chat.messages.findIndex(m=>m.id===anchor) : -1
        consecutive=at>=0 && chat.messages.slice(at+1).every(m=>m.role==='assistant')
      }
      if (base !== null && base !== revision(chat) && !consecutive) {
        return refusal(412, 'Another turn changed this session. Review your reply against the latest lesson.', 'review')
      }
      reserve.run(id,digest)
      try {
        const response = await call('/api/chat', {chatId,input})
        if (response.ok) {
          ack.run(id)
          if (input.type==='text') {
            try {
              const saved=await (await call('/api/chats/'+chatId)).json()
              const match=saved.messages.slice(chat.messages.length).find(m=>m.role==='user' && m.content===input.text)
              if(match?.id)remember.run(id,chatId,match.id)
            } catch { /* Only the optional rebase proof is missing. */ }
          }
          return accepted
        }
        const body = await response.json().catch(() => ({error:'Harness Pocket refused the turn.'}))
        if (response.status === 500 || response.status === 502 || response.status === 504) return uncertain()
        release.run(id)
        const wait = response.status === 409 && !body.code && /already running/i.test(body.error)
        return {status:response.status, body:{...body,state:wait?'wait':'review'}}
      } catch { return uncertain() }
    } finally { active.delete(chatId) }
  }
  return {submit, close:()=>db.close()}
}
