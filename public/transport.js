// One transfer per pair. Windowed sends put a bound on in-flight data even
// when the receiving disk or connection is much slower than the sender.
export const memoryLimit = 128 * 1024 * 1024
const windowBytes = 1024 * 1024
const BLOCK = 16 * 1024
export function streamFile({ socket, id, file, onError }) {
  let live = true,
    paused = false,
    busy = false,
    offset = 0,
    acked = 0,
    timer
  async function pump() {
    if (busy || !live || paused) return
    busy = true
    try {
      while (live && !paused && offset < file.size && offset - acked < windowBytes) {
        if (socket.bufferedAmount >= windowBytes) {
          timer = setTimeout(pump, 16)
          break
        }
        const part = file.slice(offset, offset + BLOCK * 3)
        if (socket.readyState !== 1) throw Error('Connection closed')
        socket.send(new Blob([id, part]))
        offset += part.size
      }
    } catch (e) {
      onError(e)
    } finally {
      busy = false
    }
  }
  return {
    start: pump,
    ack(bytes) {
      acked = bytes
      pump()
    },
    pause(value) {
      paused = value
      pump()
    },
    stop() {
      live = false
      clearTimeout(timer)
    },
  }
}
export function directFile({ file, name, size, writer, signal, progress, complete, retry, saveBlob }) {
  const sender = !!file
  const pc = new RTCPeerConnection({ iceServers: [] })
  let dc,
    active = true,
    paused = false,
    acked = 0,
    offset = 0,
    pumping = false,
    finishing = false
  let timeout,
    drain = Promise.resolve(),
    negotiation = Promise.resolve()
  const chunks = [],
    candidates = []
  function watchdog() {
    clearTimeout(timeout)
    if (!paused && active) {
      if (finishing && sender)
        timeout = setTimeout(() => {
          finishing = false
          failed()
        }, 60000)
      else if (!finishing) timeout = setTimeout(failed, pc.connectionState === 'connected' ? 30000 : 12000)
    }
  }
  function stop() {
    if (!active) return
    active = false
    clearTimeout(timeout)
    if (dc) dc.close()
    pc.close()
    chunks.length = 0
    if (writer) writer.abort().catch(() => {})
  }
  function failed() {
    if (!active || finishing) return
    stop()
    retry()
  }
  async function pump() {
    if (!active || paused || pumping || !sender || dc?.readyState !== 'open') return
    pumping = true
    try {
      while (
        active &&
        !paused &&
        offset < size &&
        dc.bufferedAmount < windowBytes &&
        offset - acked < windowBytes
      ) {
        const chunk = await file.slice(offset, offset + BLOCK).arrayBuffer()
        if (!active || paused) return
        dc.send(chunk)
        offset += chunk.byteLength
      }
      if (active && offset === size && !finishing && !paused) {
        dc.send('end')
        finishing = true
        clearTimeout(timeout)
        timeout = setTimeout(() => {
          finishing = false
          failed()
        }, 60000)
      }
    } catch {
      failed()
    } finally {
      pumping = false
    }
  }
  async function consume(data) {
    if (!active) return
    watchdog()
    if (sender) {
      if (typeof data !== 'string') throw Error('Expected acknowledgement')
      const bytes = Number(data)
      if (!Number.isSafeInteger(bytes) || bytes < acked || bytes > offset) throw Error('Bad acknowledgement')
      acked = bytes
      progress(acked)
      pump()
      return
    }
    if (data === 'end') {
      if (offset !== size) throw Error('Incomplete file')
      finishing = true
      clearTimeout(timeout)
      try {
        if (writer) {
          await writer.close()
          writer = null
        } else saveBlob(new Blob(chunks, { type: 'application/octet-stream' }), name)
        chunks.length = 0
        if (active) complete()
      } catch {
        finishing = false
        failed()
      }
      return
    }
    if (!(data instanceof ArrayBuffer) || data.byteLength > BLOCK || offset + data.byteLength > size)
      throw Error('Bad chunk')
    if (writer) await writer.write(data)
    else {
      if (size > memoryLimit) throw Error('Too large for memory')
      chunks.push(data)
    }
    if (!active) return
    offset += data.byteLength
    if (offset - acked >= 256 * 1024 || offset === size) {
      acked = offset
      dc.send(String(offset))
      progress(offset)
    }
  }
  function setup(channel) {
    dc = channel
    dc.binaryType = 'arraybuffer'
    dc.bufferedAmountLowThreshold = windowBytes / 2
    dc.onbufferedamountlow = pump
    dc.onopen = () => {
      watchdog()
      pump()
    }
    dc.onerror = failed
    dc.onclose = failed
    dc.onmessage = (e) => {
      drain = drain.then(() => consume(e.data)).catch(failed)
    }
  }
  pc.onicecandidate = ({ candidate }) => {
    if (active && candidate) signal({ candidate })
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') failed()
  }
  pc.ondatachannel = (e) => {
    if (!dc) setup(e.channel)
    else e.channel.close()
  }
  async function description(type) {
    const sdp = await (type === 'offer' ? pc.createOffer() : pc.createAnswer())
    await pc.setLocalDescription(sdp)
    if (active) signal({ description: pc.localDescription })
  }
  return {
    start() {
      watchdog()
      if (sender) {
        setup(pc.createDataChannel('localdrop', { ordered: true }))
        description('offer').catch(failed)
      }
    },
    receive(message) {
      negotiation = negotiation
        .then(async () => {
          if (!active) return
          if (message.description) {
            if (message.description.type !== (sender ? 'answer' : 'offer')) throw Error('Invalid negotiation')
            await pc.setRemoteDescription(message.description)
            for (const candidate of candidates.splice(0)) await pc.addIceCandidate(candidate)
            if (!sender) await description('answer')
          } else if (message.candidate) {
            if (pc.remoteDescription) await pc.addIceCandidate(message.candidate)
            else candidates.push(message.candidate)
          }
        })
        .catch(failed)
    },
    pause(value) {
      paused = value
      watchdog()
      pump()
    },
    stop,
  }
}
