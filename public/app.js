import { icon, logo, illustration } from './view.js'
import { directFile, streamFile, memoryLimit } from './transport.js'

const $ = (s) => document.querySelector(s)
const page = $('#page'),
  picker = $('#picker'),
  modal = $('dialog')
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const mobile = window.matchMedia('(max-width:640px)').matches
const hasRTC = typeof RTCPeerConnection !== 'undefined'
const canWrite = typeof window.showSaveFilePicker === 'function'
function load(k, fallback) {
  try {
    return localStorage.getItem(k) || fallback
  } catch {
    return fallback
  }
}
function store(k, v) {
  try {
    localStorage.setItem(k, v)
  } catch {}
}
let name = load('localdrop-name', mobile ? 'My phone' : 'My laptop')
let kind = mobile ? 'phone' : 'laptop'
let socket,
  invite,
  peer,
  tx,
  transport,
  writer,
  activeFile,
  offerFile,
  queue = [],
  objectURL,
  noticeTimer
let phase = 'connecting',
  message = '',
  timer,
  failedDirect = false
let pendingCode = new URLSearchParams(location.hash.slice(1)).get('pair')
if (pendingCode) history.replaceState(null, '', location.pathname)
document.documentElement.classList.toggle(
  'dark',
  load('localdrop-theme', mobile ? 'dark' : 'light') === 'dark',
)
$('h1').innerHTML = logo()
$('h1').setAttribute('aria-label', 'LocalDrop')
$('#theme').innerHTML = icon('theme')
$('#help').innerHTML = icon('help')
$('#theme').onclick = () =>
  store('localdrop-theme', document.documentElement.classList.toggle('dark') ? 'dark' : 'light')

function format(n) {
  if (n < 1000) return n + ' B'
  const k = Math.min(4, Math.floor(Math.log10(n) / 3))
  return (n / 1000 ** k).toFixed(k === 1 ? 0 : 2) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][k]
}
function duration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return ''
  return (
    (sec >= 3600
      ? Math.ceil(sec / 3600) + 'h'
      : sec >= 60
        ? Math.ceil(sec / 60) + 'm'
        : Math.ceil(sec) + 's') + ' left'
  )
}
function notice(msg) {
  clearTimeout(noticeTimer)
  $('#notice').textContent = msg
  noticeTimer = setTimeout(() => ($('#notice').textContent = ''), 5200)
}
function button(action, title, cls = '', mark = '') {
  return (
    '<button type="button" data-action="' +
    action +
    '" class="' +
    cls +
    '">' +
    (mark ? icon(mark) : '') +
    esc(title) +
    '</button>'
  )
}
function controls(extra, actions) {
  return '<div class="controls">' + extra + '<div class="actions">' + actions + '</div></div>'
}
function dialog(title, html, actions) {
  if (modal.open) modal.close()
  modal.innerHTML =
    '<h2 id="modal-title">' + esc(title) + '</h2>' + html + '<div class="actions">' + actions + '</div>'
  modal.showModal()
}
function transmit(type, extra = {}) {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ type, ...extra }))
}
function tell(type, extra = {}) {
  if (tx) transmit(type, { id: tx.id, ...extra })
}
function hello() {
  transmit('hello', { name, kind, rtc: hasRTC })
}
function cleanup() {
  transport?.stop()
  transport = null
  if (writer) {
    writer.abort().catch(() => {})
    writer = null
  }
  if (objectURL) {
    URL.revokeObjectURL(objectURL)
    objectURL = null
  }
  clearInterval(timer)
}
function reset() {
  cleanup()
  tx = activeFile = offerFile = null
  failedDirect = false
  queue = []
  message = ''
  phase = peer ? 'ready' : invite ? 'pair' : 'connecting'
  render()
}
function showHelp() {
  dialog(
    'LocalDrop',
    '<p>Open the address shown on the first device in a second browser on the same network. Scan its QR code or enter its six digits.</p><p>Choose a file on either device. The other person decides whether to accept it. Multiple files are offered one at a time.</p><p>Direct transfers use a WebRTC data channel. The server option passes the file through the computer hosting LocalDrop. Use a trusted network and keep both tabs open.</p>',
    button('close', 'Close', 'solid'),
  )
}
$('#help').onclick = showHelp
function pairPage() {
  const urls = invite.addresses
  const address = invite.url.split('/#')[0]
  const select =
    urls.length > 1
      ? '<select aria-label="Choose network address" id="address">' +
        urls
          .map((x) => '<option ' + (x === address ? 'selected' : '') + '>' + esc(x) + '</option>')
          .join('') +
        '</select>'
      : '<code>' + esc(address) + '</code>'
  page.innerHTML =
    '<div class="columns"><div>' +
    illustration(kind, phase) +
    '<h2>' +
    esc(name) +
    '</h2>' +
    button('rename', 'Rename', 'quiet') +
    '<p class="small">Pairing code</p><p class="code mono">' +
    invite.code.slice(0, 3) +
    ' ' +
    invite.code.slice(3) +
    '</p></div>' +
    '<div class="qrPanel"><b>Scan to pair</b><img class="qr" alt="Pairing QR code" src="data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(invite.qr) +
    '">' +
    select +
    '<p class="small">On the same Wi-Fi</p></div></div>' +
    '<form id="join"><label for="code">Have a code?</label><input id="code" class="code-input" name="code" inputmode="numeric" placeholder="000000" pattern="[0-9]{6}" autocomplete="off" maxlength="6" required><button class="solid">Pair</button></form>'
  $('#join').onsubmit = (e) => {
    e.preventDefault()
    transmit('join', { code: $('#code').value })
  }
  if ($('#address')) $('#address').onchange = (e) => transmit('refresh', { address: e.target.value })
}
const direction = () => (tx.sender ? 'to ' + peer.name : 'from ' + peer.name)
const deviceButton = () => button('devices', 'Devices', 'quiet', 'devices')
function readyPage() {
  page.innerHTML =
    '<div class="map">' +
    illustration('route', 'ready', kind, peer.kind) +
    '<div class="labels"><span>' +
    esc(name) +
    '</span><span>' +
    esc(peer.name) +
    '</span></div></div>' +
    '<div class="pocket">' +
    illustration(peer.kind, phase) +
    '<b>' +
    esc(peer.name) +
    '</b></div>' +
    '<div><h2>Ready to send</h2><p class="sub">Choose files or drop them here. Keep both screens open.</p></div>' +
    controls(deviceButton(), button('pick', 'Choose files', 'solid', 'plus'))
}
function requestPage() {
  const receiving = !tx.sender
  const direct = hasRTC && peer.rtc && !failedDirect && (tx.size <= memoryLimit || canWrite)
  const prompt = receiving ? 'From ' + peer.name : 'To ' + peer.name
  const action = receiving
    ? failedDirect
      ? 'Direct connection failed.'
      : direct
        ? 'Accept this file?'
        : 'Receive via the local server?'
    : phase === 'request'
      ? 'Waiting for approval…'
      : 'Waiting for download…'
  const note = receiving
    ? direct
      ? 'Accept uses a direct connection.'
      : 'The file will pass through the host computer.'
    : 'Keep this tab open.'
  const buttons = receiving
    ? button('cancel', 'Decline') +
      (direct
        ? button('server', 'Via server') + button('direct', 'Accept', 'solid')
        : button('server', 'Accept via server', 'solid'))
    : button('cancel', 'Cancel')
  page.innerHTML =
    '<div class="middle">' +
    illustration('inbox', phase) +
    '<h2>' +
    esc(tx.name) +
    '</h2><p>' +
    format(tx.size) +
    ' · ' +
    esc(prompt) +
    '</p><p><b>' +
    action +
    '</b></p><p class="small">' +
    note +
    '</p></div>' +
    controls('', buttons)
}
function updateProgress() {
  if (!tx || !$('#fill')) return
  const done = phase === 'done',
    paused = phase === 'paused'
  const pct = done ? 100 : Math.min(99, Math.floor((100 * tx.bytes) / Math.max(tx.size, 1)))
  const seconds = (performance.now() - tx.sampleTime) / 1000
  if (!paused && seconds >= 0.5) {
    const speed = (tx.bytes - tx.sampleBytes) / seconds
    tx.speed = tx.speed ? tx.speed * 0.5 + speed * 0.5 : speed
    tx.sampleTime = performance.now()
    tx.sampleBytes = tx.bytes
  }
  const action = done
    ? tx.sender
      ? 'Sent'
      : 'Received'
    : paused
      ? 'Paused'
      : tx.sender
        ? 'Sending'
        : 'Receiving'
  const count = format(tx.bytes) + ' of ' + format(tx.size)
  $('#pct').textContent = pct + '%'
  $('#fill').style.width = pct + '%'
  $('#fill').classList.toggle('empty', !pct)
  $('.track').setAttribute('aria-valuenow', String(pct))
  $('#action').textContent = action + ' ' + direction()
  $('#byteCount').textContent = count
  $('#caption').textContent = action + ' · ' + count
  $('#speed').textContent = done
    ? 'Complete'
    : paused
      ? ''
      : tx.speed > 1
        ? format(Math.round(tx.speed)) + '/s · ' + duration((tx.size - tx.bytes) / tx.speed)
        : tx.bytes
          ? 'Finishing…'
          : 'Connecting…'
}
function progressPage() {
  const done = phase === 'done',
    paused = phase === 'paused'
  const sender = tx.sender ? { name, kind } : peer,
    receiver = tx.sender ? peer : { name, kind }
  const title = '<div class="file" title="' + esc(tx.name) + '">' + esc(tx.name) + '</div>'
  const mode = tx.mode === 'direct' ? 'Direct' : 'Via local server'
  let buttons = done
    ? (objectURL ? button('save', 'Save again') : '') +
      (queue.length
        ? button('next', 'Next file (' + queue.length + ')', 'solid')
        : button('ready', 'Done', 'solid'))
    : button('confirmCancel', 'Cancel') +
      button('pause', paused ? 'Resume' : 'Pause', 'solid', paused ? 'play' : 'pause')
  if (phase === 'download')
    buttons = button('cancel', 'Cancel') + button('download', 'Start download', 'solid')
  page.innerHTML =
    '<div class="map ' +
    (phase === 'running' ? 'moving' : '') +
    '">' +
    illustration('route', phase, sender.kind, receiver.kind) +
    '<div class="labels"><span>' +
    esc(sender.name) +
    '</span><span>' +
    esc(receiver.name) +
    '</span></div></div>' +
    '<div class="pocket">' +
    illustration('inbox', phase) +
    title +
    '<div class="sub" id="action"></div></div>' +
    '<div class="detail"><div class="line">' +
    title +
    '<span class="smallBytes mono" id="byteCount"></span><strong class="percent" id="pct"></strong></div>' +
    '<div class="track" aria-label="File progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div id="fill"></div></div>' +
    '<div class="meta"><span class="desktopOnly" id="caption"></span><span id="speed"></span></div></div>' +
    controls(
      '<div>' + deviceButton() + '<span class="routeLabel small"> · ' + mode + '</span></div>',
      buttons,
    )
  updateProgress()
}
function render() {
  if (phase === 'pair') pairPage()
  else if (phase === 'ready') readyPage()
  else if (phase === 'request' || phase === 'waiting') requestPage()
  else if (phase === 'connecting')
    page.innerHTML =
      '<div class="middle">' +
      illustration(kind, 'paused') +
      '<h2>Connecting…</h2><p class="small">Looking for the LocalDrop server.</p></div>'
  else if (phase === 'ended')
    page.innerHTML =
      '<div class="middle">' +
      illustration('inbox', 'paused') +
      '<h2>' +
      esc(message) +
      '</h2>' +
      button('ready', 'Back to devices', 'solid') +
      '</div>'
  else progressPage()
}

function save(url, fileName) {
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.append(a)
  a.click()
  a.remove()
}
function launch(mode) {
  phase = 'running'
  tx.mode = mode
  tx.sampleTime = performance.now()
  tx.sampleBytes = tx.bytes = tx.speed = 0
  render()
  timer = setInterval(updateProgress, 300)
  const id = tx.id
  const valid = () => tx?.id === id && ['running', 'paused'].includes(phase)
  if (mode === 'stream') {
    if (tx.sender) {
      transport = streamFile({
        id,
        file: activeFile,
        socket,
        onError: () => {
          if (valid()) tell('cancel')
        },
      })
      transport.start()
    }
    return
  }
  const retry = () => {
    if (valid()) tell('retry')
  }
  try {
    transport = directFile({
      file: tx.sender ? activeFile : null,
      writer,
      size: tx.size,
      name: tx.name,
      signal: (data) => {
        if (valid()) tell('signal', { data })
      },
      progress: (bytes) => {
        if (valid()) tx.bytes = bytes
      },
      complete: () => {
        if (valid()) tell('complete')
      },
      saveBlob: (blob, fileName) => {
        if (!valid()) return
        objectURL = URL.createObjectURL(blob)
        save(objectURL, fileName)
      },
      retry,
    })
    writer = null
    transport.start()
  } catch {
    retry()
  }
}
async function accept(mode) {
  if (!tx || tx.sender || phase !== 'request') return
  const current = tx
  if (mode === 'direct' && tx.size > memoryLimit) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: tx.name })
      const output = await handle.createWritable()
      if (tx !== current || phase !== 'request') {
        await output.abort()
        return
      }
      writer = output
    } catch (e) {
      if (e.name !== 'AbortError') notice('Cannot write to disk here. Try the server option.')
      return
    }
  }
  tell('accept', { mode })
}
function next() {
  if (!queue.length || !peer) return
  cleanup()
  tx = null
  failedDirect = false
  offerFile = queue.shift()
  phase = 'offering'
  page.innerHTML = '<p>Preparing the request…</p>'
  transmit('offer', { name: offerFile.name, size: offerFile.size })
}
function sendFiles(items) {
  if (!peer || phase !== 'ready' || !items.length) return
  queue = Array.from(items)
  next()
}
function onMessage(m) {
  switch (m.type) {
    case 'error':
      notice(m.message)
      if (phase === 'offering') reset()
      return
    case 'invite': {
      const input = $('#code')
      const typing = input && document.activeElement === input
      const old = input?.value
      invite = m
      phase = 'pair'
      render()
      if (old) $('#code').value = old
      if (typing) $('#code').focus()
      if (pendingCode) {
        transmit('join', { code: pendingCode })
        pendingCode = null
      }
      return
    }
    case 'paired':
      peer = { name: m.peer, kind: m.kind, rtc: m.rtc }
      invite = null
      modal.close()
      reset()
      return
    case 'unpaired':
      peer = null
      modal.close()
      reset()
      notice('Device disconnected.')
      return
    case 'offered':
    case 'request': {
      const sender = m.type === 'offered'
      cleanup()
      modal.close()
      activeFile = sender ? offerFile : null
      if (!sender) queue = []
      offerFile = null
      tx = { id: m.id, name: m.name, size: m.size, bytes: 0, sender }
      failedDirect = false
      phase = 'request'
      render()
      return
    }
    case 'retry':
      if (!tx) return
      cleanup()
      modal.close()
      tx.id = m.id
      tx.bytes = 0
      failedDirect = true
      phase = 'request'
      render()
      if (tx.sender) notice('Direct connection failed. Waiting for the other device.')
      return
  }
  if (!tx || m.id !== tx.id) return
  switch (m.type) {
    case 'direct':
      launch('direct')
      break
    case 'signal':
      transport?.receive(m.data)
      break
    case 'waiting':
      phase = 'waiting'
      render()
      break
    case 'download':
      if (!/^\/receive\/[a-f0-9]{40}$/.test(m.url)) return
      phase = 'download'
      tx.url = m.url
      tx.mode = 'stream'
      render()
      save(tx.url, tx.name)
      break
    case 'stream':
      launch('stream')
      break
    case 'progress':
      tx.bytes = m.bytes
      transport?.ack(m.bytes)
      break
    case 'pause':
      phase = m.paused ? 'paused' : 'running'
      tx.sampleTime = performance.now()
      tx.sampleBytes = tx.bytes
      tx.speed = 0
      transport?.pause(m.paused)
      render()
      break
    case 'done':
      phase = 'done'
      tx.bytes = tx.size
      modal.close()
      clearInterval(timer)
      transport?.stop()
      transport = null
      activeFile = null
      render()
      break
    case 'ended':
      cleanup()
      modal.close()
      activeFile = null
      queue = []
      message = m.reason
      phase = 'ended'
      render()
      break
  }
}
function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  socket = new WebSocket(proto + '//' + location.host + '/pair')
  socket.onopen = hello
  socket.onmessage = (e) => onMessage(JSON.parse(e.data))
  socket.onclose = () => {
    const lost = !!peer
    peer = null
    invite = null
    modal.close()
    reset()
    if (lost) notice('Connection lost. Pair again to send another file.')
    setTimeout(connect, 2500)
  }
}
document.addEventListener('click', (e) => {
  const control = e.target.closest('[data-action]')
  if (!control) return
  const action = control.dataset.action
  switch (action) {
    case 'close':
      modal.close()
      break
    case 'rename':
      dialog(
        'This device',
        '<label>Name<input id="name" maxlength="32" value="' + esc(name) + '" required></label>',
        button('close', 'Cancel') + button('change', 'Save', 'solid'),
      )
      $('#name').select()
      break
    case 'change':
      if (!$('#name').value.trim()) return
      name = $('#name').value.trim()
      store('localdrop-name', name)
      hello()
      modal.close()
      render()
      break
    case 'devices':
      dialog(
        'Paired devices',
        '<p><b>' +
          esc(name) +
          '</b> · This device</p><p>' +
          esc(peer.name) +
          '</p>' +
          (tx && phase !== 'done' ? '<p>Disconnecting will stop the current transfer.</p>' : ''),
        button('leave', 'Disconnect') + button('close', 'Close', 'solid'),
      )
      break
    case 'leave':
      modal.close()
      transmit('leave')
      break
    case 'pick':
      picker.click()
      break
    case 'direct':
      accept('direct')
      break
    case 'server':
      dialog(
        'Use the local server?',
        '<p>The file will pass through the computer hosting LocalDrop. It is streamed to your downloads without being saved on the server.</p><p>Use this option only on a trusted network.</p>',
        button('close', 'Back') + button('stream', 'Accept', 'solid'),
      )
      break
    case 'stream':
      modal.close()
      accept('stream')
      break
    case 'confirmCancel':
      dialog(
        'Cancel transfer?',
        '<p>Stop sending ' + esc(tx.name) + '?</p>',
        button('close', 'Keep transfer') + button('cancel', 'Stop sending', 'solid'),
      )
      break
    case 'cancel':
      modal.close()
      tell('cancel')
      break
    case 'pause':
      tell('pause', { paused: phase !== 'paused' })
      break
    case 'next':
      next()
      break
    case 'download':
      save(tx.url, tx.name)
      break
    case 'save':
      save(objectURL, tx.name)
      break
    case 'ready':
      reset()
      break
  }
})
picker.onchange = () => {
  sendFiles(picker.files)
  picker.value = ''
}
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  if (phase === 'ready') document.body.classList.add('dragging')
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dragging')
})
window.addEventListener('drop', (e) => {
  e.preventDefault()
  document.body.classList.remove('dragging')
  if (phase === 'ready') sendFiles(e.dataTransfer.files)
  else notice('Pair two devices and wait for the current transfer to finish.')
})
render()
connect()
