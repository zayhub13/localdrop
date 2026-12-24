import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomBytes, randomInt } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QRCodeSVG } from 'qrcode.react'

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/transport.js', ['transport.js', 'text/javascript; charset=utf-8']],
  ['/view.js', ['view.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
])
const key = () => randomBytes(20).toString('hex')
const write = (ws, msg) => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}
const fail = (ws, message) => write(ws, { type: 'error', message })
const clean = (str, max = 80) =>
  String(str || '')
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .slice(0, max)
const fileName = (str) =>
  clean(str, 160)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^\.+|[. ]+$/g, '') || 'download'
export function localURLs(port, host, interfaces = networkInterfaces()) {
  if (host !== '0.0.0.0') return ['http://' + host + ':' + port]
  // Present the Wi-Fi address first when Windows also lists VM or VPN adapters.
  const rank = (name) => {
    if (/vmware|virtual|vethernet|vbox|vpn|docker|loopback|hyper-v|^tun|^tap/i.test(name)) return 2
    return /wi-?fi|wireless|^wl/i.test(name) ? 0 : 1
  }
  return [
    ...new Set(
      Object.entries(interfaces)
        .sort(([a], [b]) => rank(a) - rank(b))
        .flatMap(([, addresses]) => addresses)
        .filter((a) => !a.internal && a.family === 'IPv4')
        .map((a) => 'http://' + a.address + ':' + port),
    ),
  ]
}
const qr = (value) =>
  renderToStaticMarkup(
    React.createElement(QRCodeSVG, {
      xmlns: 'http://www.w3.org/2000/svg',
      value,
      level: 'M',
      marginSize: 4,
      size: 196,
    }),
  )

export function createApp({ host = '127.0.0.1', port = 0 } = {}) {
  const guests = new Map(),
    downloads = new Map(),
    attempts = new Map()
  const server = http.createServer(serve)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false })
  function serve(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    if (req.method !== 'GET') return res.writeHead(405).end()
    const path = req.url.split('?')[0]
    if (path.startsWith('/receive/')) {
      const secret = path.slice(9)
      const transfer = downloads.get(secret)
      if (!transfer || transfer.phase !== 'waiting') return res.writeHead(404).end('Transfer expired.')
      downloads.delete(secret)
      transfer.phase = 'stream'
      transfer.response = res
      res.on('close', () => {
        if (!res.writableFinished) finish(transfer, 'Download closed')
      })
      res.on('error', () => finish(transfer, 'Download interrupted'))
      const encoded = encodeURIComponent(transfer.name.toWellFormed()).replace(
        /['()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16),
      )
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encoded,
        'Content-Length': transfer.size,
        'Content-Security-Policy': "default-src 'none'; sandbox",
      })
      res.flushHeaders()
      broadcast(transfer, { type: 'stream' })
      if (!transfer.size) res.end(() => finish(transfer))
      return
    }
    const asset = assets.get(path)
    if (!asset) return res.writeHead(404).end('Not found')
    res.setHeader('Content-Type', asset[1])
    createReadStream(new URL('./public/' + asset[0], import.meta.url))
      .on('error', () => res.destroy())
      .pipe(res)
  }
  server.on('upgrade', (req, socket, head) => {
    const host = req.headers.host
    if (req.url !== '/pair' || !['http://' + host, 'https://' + host].includes(req.headers.origin))
      return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req))
  })
  function clearInvite(w) {
    if (w.invite) {
      guests.delete(w.invite.code)
      guests.delete(w.invite.token)
      w.invite = null
    }
  }
  function invite(w) {
    clearInvite(w)
    let code
    do {
      code = String(randomInt(100000, 1000000))
    } while (guests.has(code))
    const token = key()
    const expires = Date.now() + 300000
    w.invite = { code, token, expires }
    guests.set(code, w)
    guests.set(token, w)
    const url = w.address + '/#pair=' + token
    write(w, { type: 'invite', code, expires, url, qr: qr(url), addresses: w.addresses })
  }
  function broadcast(t, msg) {
    for (const w of [t.from, t.to]) write(w, { ...msg, id: t.id })
  }
  function finish(t, reason) {
    if (!t || t.closed) return
    t.closed = true
    clearTimeout(t.timer)
    if (t.secret) downloads.delete(t.secret)
    if (reason && t.response && !t.response.writableFinished) t.response.destroy()
    t.from.transfer = t.to.transfer = null
    broadcast(t, reason ? { type: 'ended', reason } : { type: 'done' })
  }
  function unpair(w) {
    finish(w.transfer, 'Device disconnected')
    const peer = w.peer
    if (peer) {
      peer.peer = w.peer = null
      for (const p of [w, peer]) {
        if (p.readyState === WebSocket.OPEN) {
          write(p, { type: 'unpaired' })
          invite(p)
        }
      }
    }
  }
  function join(w, code) {
    const now = Date.now()
    let count = attempts.get(w.ip)
    if (!count || now >= count.until) {
      count = { n: 0, until: now + 60000 }
      attempts.set(w.ip, count)
    }
    if (count.n >= 12) return fail(w, 'Too many tries. Wait one minute.')
    const peer = guests.get(code)
    if (!peer || peer === w || peer.peer || w.peer || peer.invite.expires < now) {
      count.n++
      return fail(w, 'Code unavailable. Check the other screen for a new code.')
    }
    clearInvite(w)
    clearInvite(peer)
    w.peer = peer
    peer.peer = w
    for (const p of [w, peer])
      write(p, { type: 'paired', peer: p.peer.name, rtc: p.peer.rtc, kind: p.peer.kind })
  }
  function binary(w, data) {
    const t = w.transfer
    if (!t || t.from !== w || t.phase !== 'stream') return
    // Bind every chunk to a unique transfer, including after cancellation.
    if (data.length < 41 || data.subarray(0, 40).toString() !== t.id) return
    const chunk = data.subarray(40)
    if (t.bytes + chunk.length > t.size || t.bytes - t.acked > 2 * 1024 * 1024)
      return finish(t, 'Invalid stream length')
    t.bytes += chunk.length
    const through = t.bytes
    t.response.write(chunk, (err) => {
      if (t.closed) return
      if (err) return finish(t, 'Download interrupted')
      t.acked = through
      broadcast(t, { type: 'progress', bytes: through })
      if (through === t.size) t.response.end(() => finish(t))
    })
  }
  function receive(w, m) {
    if (!m || typeof m.type !== 'string') return
    if (m.type === 'hello' && !w.peer) {
      w.name = clean(m.name, 32) || 'Device'
      w.rtc = !!m.rtc
      w.kind = m.kind === 'phone' ? 'phone' : 'laptop'
      if (!w.invite) invite(w)
      return
    }
    if (!w.name) return
    if (m.type === 'join' && !w.peer) return join(w, String(m.code))
    if (m.type === 'refresh' && !w.peer) {
      if (w.addresses.includes(m.address)) w.address = m.address
      return invite(w)
    }
    if (!w.peer) return
    if (m.type === 'leave') return unpair(w)
    if (m.type === 'offer') {
      if (w.transfer) return fail(w, 'A transfer is already in progress.')
      if (!Number.isSafeInteger(m.size) || m.size < 0) return fail(w, 'File size unavailable.')
      const t = {
        id: key(),
        phase: 'offer',
        bytes: 0,
        acked: 0,
        from: w,
        to: w.peer,
        name: fileName(m.name),
        size: m.size,
        paused: false,
      }
      w.transfer = w.peer.transfer = t
      t.timer = setTimeout(() => finish(t, 'Request expired'), 120000)
      write(w, { type: 'offered', id: t.id, name: t.name, size: t.size })
      write(w.peer, { type: 'request', id: t.id, name: t.name, size: t.size })
      return
    }
    const t = w.transfer
    if (!t || t.id !== m.id) return
    if (m.type === 'cancel')
      return finish(t, t.phase === 'offer' && t.to === w ? 'Declined' : 'Transfer canceled')
    if (m.type === 'accept' && w === t.to && t.phase === 'offer') {
      clearTimeout(t.timer)
      if (m.mode === 'direct' && w.rtc && w.peer.rtc) {
        t.phase = 'direct'
        broadcast(t, { type: 'direct' })
      } else if (m.mode === 'stream') {
        t.phase = 'waiting'
        t.secret = key()
        downloads.set(t.secret, t)
        t.timer = setTimeout(() => {
          if (t.phase === 'waiting') finish(t, 'Download did not start')
        }, 90000)
        write(w, { type: 'download', url: '/receive/' + t.secret, id: t.id })
        write(w.peer, { type: 'waiting', id: t.id })
      } else finish(t, 'No compatible transfer mode')
      return
    }
    if (m.type === 'pause' && ['direct', 'stream'].includes(t.phase)) {
      t.paused = !!m.paused
      return broadcast(t, { type: 'pause', paused: t.paused })
    }
    if (t.phase !== 'direct') return
    if (m.type === 'signal') return write(w.peer, { type: 'signal', id: t.id, data: m.data })
    if (m.type === 'complete' && w === t.to) return finish(t)
    if (m.type === 'retry') {
      t.phase = 'offer'
      t.id = key()
      t.paused = false
      t.timer = setTimeout(() => finish(t, 'Request expired'), 120000)
      broadcast(t, { type: 'retry' })
    }
  }
  sockets.on('connection', (w, req) => {
    w.ip = req.socket.remoteAddress
    const via = req.headers.host
    w.addresses = localURLs(server.address().port, host)
    const origin = req.headers.origin
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(via)) w.addresses = [origin]
    if (!w.addresses.length) w.addresses = [origin]
    w.address = w.addresses[0]
    w.alive = true
    w.on('pong', () => (w.alive = true))
    w.on('error', () => w.terminate())
    w.on('close', () => {
      clearInvite(w)
      unpair(w)
    })
    w.on('message', (bytes, raw) => {
      try {
        if (raw) binary(w, bytes)
        else receive(w, JSON.parse(bytes.toString()))
      } catch {
        w.close(1008, 'Unexpected message')
      }
    })
  })
  const heartbeat = setInterval(() => {
    for (const w of sockets.clients) {
      if (!w.alive) {
        w.terminate()
        continue
      }
      w.alive = false
      w.ping()
      if (w.invite?.expires <= Date.now()) invite(w)
    }
    for (const [ip, c] of attempts) if (c.until < Date.now()) attempts.delete(ip)
  }, 20000)
  heartbeat.unref()
  return {
    server,
    start: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => resolve(server.address().port))
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeat)
        for (const w of sockets.clients) w.terminate()
        sockets.close()
        server.close(resolve)
      }),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || '0.0.0.0'
  const port = await createApp({ host, port: Number(process.env.PORT || 3030) }).start()
  const laptopHost = host === '0.0.0.0' ? '127.0.0.1' : host
  console.log('LocalDrop   http://' + laptopHost + ':' + port)
  if (host !== '127.0.0.1' && host !== 'localhost') {
    for (const url of localURLs(port, host)) console.log('Pair on the same network   ' + url)
  }
}
