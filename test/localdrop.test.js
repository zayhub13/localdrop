import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'
import { JSDOM, VirtualConsole } from 'jsdom'
import { createApp, localURLs } from '../server.js'
import { startLocalDrop } from '../start-windows.js'

test('the Windows launcher creates a fresh pairing session if its preferred port is busy', async (t) => {
  const host = '127.0.0.1'
  const first = await startLocalDrop(0, host)
  t.after(() => first.close())
  const busyPort = first.server.address().port
  const second = await startLocalDrop(busyPort, host)
  t.after(() => second.close())
  const port = second.server.address().port
  assert.notEqual(port, busyPort)
  const origin = 'http://' + host + ':' + port
  const socket = new WebSocket('ws://' + host + ':' + port + '/pair', { origin })
  t.after(() => socket.terminate())
  const invite = await new Promise((resolve, reject) => {
    socket.once('error', reject)
    socket.once('open', () => socket.send(JSON.stringify({ type: 'hello', name: 'Laptop' })))
    socket.once('message', (data) => resolve(JSON.parse(data.toString())))
  })
  assert.equal(invite.type, 'invite')
  assert.equal(new URL(invite.url).origin, origin)
  assert.ok(invite.qr.includes('<svg'))
})

test('a laptop invitation prefers Wi-Fi over virtual network adapters', () => {
  const ipv4 = (address) => [{ address, family: 'IPv4', internal: false }]
  const adapters = {
    'VMware Network Adapter VMnet1': ipv4('192.168.255.1'),
    'vEthernet (WSL)': ipv4('172.17.0.1'),
    Ethernet: ipv4('192.168.0.3'),
    'Wi-Fi': ipv4('192.168.1.2'),
    Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  }
  assert.deepEqual(localURLs(3030, '0.0.0.0', adapters), [
    'http://192.168.1.2:3030',
    'http://192.168.0.3:3030',
    'http://192.168.255.1:3030',
    'http://172.17.0.1:3030',
  ])
  assert.deepEqual(localURLs(3030, '127.0.0.1', adapters), ['http://127.0.0.1:3030'])
})

const [view, transport, app] = await Promise.all(
  ['view', 'transport', 'app'].map((file) =>
    readFile(new URL('../public/' + file + '.js', import.meta.url), 'utf8'),
  ),
)
const source = [
  'const {icon,logo,illustration}=(()=>{' + view + ';return {icon,logo,illustration}})()',
  'const {directFile,streamFile,memoryLimit}=(()=>{' +
    transport +
    ';return {directFile,streamFile,memoryLimit}})()',
  app.replace(/^import .+$/gm, ''),
  'window.invitation=()=>invite.url',
]
  .join(';\n')
  .replace(/^export /gm, '')
async function until(condition, label) {
  const deadline = Date.now() + 5000
  while (!condition()) {
    if (Date.now() > deadline) throw Error('Timed out waiting for ' + label)
    await delay(10)
  }
}
async function pair(t, { rtc, scan = false } = {}) {
  const server = createApp()
  const url = 'http://127.0.0.1:' + (await server.start())
  const html = await (await fetch(url)).text()
  const clients = [],
    errors = []
  t.after(async () => {
    for (const c of clients) {
      c.ws.onclose = null
      c.ws.terminate()
      c.w.close()
    }
    await server.close()
    assert.deepEqual(errors, [])
  })
  function client(name, fragment = '') {
    const vc = new VirtualConsole()
    vc.on('jsdomError', (e) => errors.push(e.message))
    const dom = new JSDOM(html, {
      url: url + fragment,
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      virtualConsole: vc,
    })
    const w = dom.window,
      d = w.document,
      $ = (q) => d.querySelector(q)
    const item = { w, $, downloads: [], blobs: [] }
    w.localStorage.setItem('localdrop-name', name)
    w.matchMedia = () => ({ matches: name === 'Phone' })
    w.WebSocket = class extends WebSocket {
      constructor(path) {
        super(path, { origin: url })
        item.ws = this
      }
    }
    if (rtc) w.RTCPeerConnection = rtc
    w.ArrayBuffer = ArrayBuffer
    w.Blob = Blob
    w.URL.createObjectURL = (blob) => {
      item.blobs.push(blob)
      return 'blob:example'
    }
    w.URL.revokeObjectURL = () => {}
    w.HTMLAnchorElement.prototype.click = function () {
      item.downloads.push(this.href)
    }
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
    w.eval(source)
    item.click = (action) => {
      const el = $('[data-action="' + action + '"]')
      assert.ok(el, action + ' missing on ' + name + ' ' + $('#page').textContent)
      el.click()
    }
    item.send = (...files) => {
      const picker = $('#picker')
      Object.defineProperty(picker, 'files', { value: files, configurable: true })
      picker.onchange()
    }
    item.wait = (action) => until(() => $('[data-action="' + action + '"]'), name + ' ' + action)
    clients.push(item)
    return item
  }
  const a = client('Laptop')
  await until(() => a.$('.qr'), 'QR')
  const link = a.w.invitation()
  assert.match(decodeURIComponent(a.$('.qr').src), /xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.match(link, /#pair=[a-f0-9]{40}$/)
  const b = client('Phone', scan ? new URL(link).hash : '')
  if (!scan) {
    await until(() => b.$('#code'), 'code input')
    const code = a.$('.code').textContent.replace(' ', '')
    b.$('#code').value = code
    b.$('#join').requestSubmit()
  }
  await a.wait('pick')
  await b.wait('pick')
  return { a, b, url }
}
const sendFile = (a, data, name = 'Manila.zip') => a.send(new File([data], name))
test('two clients, a QR invite, consent and a multi-window streamed download', async (t) => {
  const { a, b } = await pair(t, { scan: true })
  const input = randomBytes(3 * 1024 * 1024 + 71)
  sendFile(a, input, 'mañana & 📦.zip')
  await b.wait('server')
  assert.equal(b.downloads.length, 0)
  b.click('server')
  assert.equal(b.downloads.length, 0)
  b.click('stream')
  await until(() => b.downloads.length, 'download invitation')
  const res = await fetch(b.downloads[0])
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-disposition'), /attachment; filename.*ma%C3%B1ana/)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), input)
  await a.wait('ready')
  await b.wait('ready')
  assert.equal(a.$('#pct').textContent, '100%')
  assert.equal((await fetch(b.downloads[0])).status, 404)
})
test('manual pairing, decline, reverse direction, empty file and disconnect', async (t) => {
  const { a, b } = await pair(t)
  sendFile(b, 'blocked', '<b>filename</b>.zip')
  await a.wait('server')
  assert.equal(a.$('h2 b'), null)
  a.click('cancel')
  await b.wait('ready')
  assert.match(b.$('h2').textContent, /Declined/)
  assert.equal(a.downloads.length, 0)
  b.click('ready')
  sendFile(b, '', 'empty')
  await a.wait('server')
  a.click('server')
  a.click('stream')
  await until(() => a.downloads.length, 'empty file')
  const response = await fetch(a.downloads[0])
  assert.equal(response.status, 200)
  assert.equal((await response.arrayBuffer()).byteLength, 0)
  await b.wait('ready')
  b.click('ready')
  sendFile(b, 'stop')
  await a.wait('server')
  b.ws.onclose = null
  b.ws.terminate()
  await until(() => a.$('.qr'), 'new invitation after disconnect')
})
test('aborted streamed download frees the pair', async (t) => {
  const { a, b } = await pair(t)
  sendFile(a, new Uint8Array(8 * 1024 * 1024))
  await b.wait('server')
  b.click('server')
  b.click('stream')
  await until(() => b.downloads.length, 'download')
  const response = await fetch(b.downloads[0])
  await response.body.cancel()
  await a.wait('ready')
  assert.match(a.$('h2').textContent, /Download/)
  a.click('ready')
  await a.wait('pick')
})

// WebRTC is provided by browsers. This double implements an ordered reliable
// channel so the test exercises the actual signaling, chunk and ACK code.
function channelPair() {
  const pcs = []
  return class Peer {
    constructor() {
      pcs.push(this)
    }
    createDataChannel() {
      const c = {
        bufferedAmount: 0,
        readyState: 'connecting',
        close() {
          this.readyState = 'closed'
        },
      }
      this.dc = c
      return c
    }
    async createOffer() {
      return { type: 'offer', sdp: 'test' }
    }
    async createAnswer() {
      return { type: 'answer', sdp: 'test' }
    }
    async setLocalDescription(desc) {
      this.localDescription = desc
    }
    async setRemoteDescription(desc) {
      if (desc.type === 'offer') {
        const c = this.createDataChannel()
        this.ondatachannel({ channel: c })
      } else {
        const tx = this.dc,
          rx = pcs.find((p) => p !== this).dc
        for (const [a, b] of [
          [tx, rx],
          [rx, tx],
        ]) {
          a.readyState = 'open'
          a.send = (data) =>
            setTimeout(() => {
              if (b.readyState === 'open') b.onmessage({ data })
            }, 7)
        }
        rx.onopen()
        tx.onopen()
      }
    }
    close() {}
  }
}
test('direct channel simulation uses real signaling, pause/resume, multiple files and exact bytes', async (t) => {
  const { a, b } = await pair(t, { rtc: channelPair() })
  const data = randomBytes(6 * 1024 * 1024 + 1)
  a.send(new File([data], 'First.zip'), new File(['hello'], 'Next.txt'))
  await b.wait('direct')
  b.click('direct')
  await a.wait('pause')
  a.click('pause')
  await until(() => b.$('[data-action=pause]')?.textContent === 'Resume', 'remote pause')
  await delay(70)
  assert.equal(b.downloads.length, 0)
  b.click('pause')
  await a.wait('next')
  assert.equal(b.downloads.length, 1)
  assert.deepEqual(Buffer.from(await b.blobs[0].arrayBuffer()), data)
  a.click('next')
  await b.wait('direct')
  assert.match(b.$('#page').textContent, /Next.txt/)
  b.click('cancel')
  await a.wait('ready')
})
test('failed direct negotiation requests fresh consent before server transfer', async (t) => {
  const { a, b } = await pair(t, {
    rtc: class Unavailable {
      constructor() {
        throw Error('blocked')
      }
    },
  })
  sendFile(a, 'hello')
  await b.wait('direct')
  b.click('direct')
  await until(() => b.$('#page').textContent.includes('Direct connection failed'), 'retry')
  assert.equal(b.downloads.length, 0)
  b.click('cancel')
  await a.wait('ready')
})
