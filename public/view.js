// Pixel illustrations are drawn on integer grids at their native sizes.
function group(x, y, s, body, attrs = '') {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')" ' + attrs + '>' + body + '</g>'
}
const box = (x, y, w, h, c = 'ink', extra = '') =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" fill="' +
  col(c) +
  '" ' +
  extra +
  '/>'
const path = (d, c = 'ink', extra = '') => '<path d="' + d + '" fill="' + col(c) + '" ' + extra + '/>'
const col = (c) => ({ ink: 'var(--ink)', paper: 'var(--paper)' })[c] || c
const glyph = (x, y, s, art) => group(x, y, s, art, 'shape-rendering="crispEdges"')
const dots = (w, h, x, y, c = 'ink') => box(x, y, w, h, 'url(#dots)')
const typeface = {
  L: ['110000', '110000', '110000', '110000', '110000', '110000', '110000', '111111'],
  o: ['000000', '000000', '011110', '110011', '110011', '110011', '110011', '011110'],
  c: ['000000', '000000', '011110', '110011', '110000', '110000', '110011', '011110'],
  a: ['000000', '000000', '011110', '000011', '011111', '110011', '110011', '011111'],
  l: ['110', '110', '110', '110', '110', '110', '110', '011'],
  D: ['111110', '110011', '110011', '110011', '110011', '110011', '110011', '111110'],
  r: ['00000', '00000', '11011', '11100', '11000', '11000', '11000', '11000'],
  p: ['000000', '000000', '111110', '110011', '110011', '110011', '110011', '111110', '110000', '110000'],
}
function wordmark(mid, y) {
  let off = 0,
    d = ''
  for (const ch of 'LocalDrop') {
    const rows = typeface[ch]
    rows.forEach((row, j) =>
      [...row].forEach((x, i) => {
        if (x === '1') d += 'M' + (off + i) + ' ' + j + 'h1v1h-1z'
      }),
    )
    off += rows[0].length + 1
  }
  return glyph(mid - (off - 1), y, 2, path(d))
}
function face(x, y, side) {
  const eyes =
    phase === 'done'
      ? path('M0 2h1V1h3v1h1v1H4V2H1v1H0zM10 2h1V1h3v1h1v1h-1V2h-3v1h-1z')
      : phase === 'paused'
        ? box(0, 3, 4, 1) + box(10, 3, 4, 1)
        : box(side ? 2 : 0, 0, 2, 4) + box(side ? 12 : 10, 0, 2, 4)
  const smile = phase === 'paused' ? box(5, 8, 4, 1) : path('M3 6h1v1h1v1h4V7h1V6h1v2h-1v1H9v1H5V9H4V8H3z')
  return group(x, y, 1, eyes + smile)
}
function laptop() {
  let a = path(
    'M6 35V2h1V1h1V0h48v1h1v1h1v33h1v2h1v2h1v2h1v2h1v2h1v4h-1v1H1v-1H0v-4h1v-2h1v-2h1v-2h1v-2h1v-2z',
  )
  a += box(8, 2, 48, 32, 'paper') + box(10, 4, 44, 27) + box(11, 5, 42, 25, 'paper')
  a += dots(40, 1, 12, 5) + dots(1, 23, 11, 6) + dots(1, 23, 52, 6) + dots(40, 1, 12, 29)
  a += box(8, 33, 48, 1, 'paper') + box(12, 32, 4, 1) + box(52, 32, 1, 1)
  a += face(26, 13, true)
  a += path('M7 36h50v2h1v2h1v2h1v2h1v1H3v-1h1v-2h1v-2h1v-2h1z', 'paper')
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 10; i++) a += box(12 + i * 4 - (r === 2 ? 1 : 0), 37 + r * 2, 3, 1)
  a += box(24, 41, 15, 1) + box(26, 43, 12, 1) + box(27, 44, 10, 1, 'paper')
  a += box(2, 47, 60, 1, 'paper') + box(27, 47, 10, 1) + dots(5, 1, 4, 47)
  a += dots(6, 2, 1, 49) + dots(56, 1, 6, 50)
  return a
}
function handset(tablet = false) {
  const w = tablet ? 42 : 28
  let a = path('M3 0H' + (w - 3) + 'v1h2v2h1v44h-1v2h-2v1H3v-1H1v-2H0V3h1V1h2z')
  a +=
    box(3, 2, w - 6, 46, 'paper') +
    box(2, 3, w - 4, 44, 'paper') +
    box(3, 4, w - 6, 40) +
    box(4, 5, w - 8, 38, 'paper')
  a += box(w / 2 - 3, 5, 6, 1) + box(w / 2 - 3, 45, 6, 1) + dots(w - 9, 1, 5, 42) + dots(1, 35, w - 5, 7)
  a += box(-1, 10, 1, 4) + box(-1, 16, 1, 3) + box(w, 11, 1, 7)
  a += face(w / 2 - 7, 18, false) + dots(w - 3, 1, 3, 50)
  return a
}
function documentArt() {
  let a = path('M0 0h15v1h1v1h1v1h1v1h1v1h1v1h1v21H0z')
  a += path('M1 1h13v6h6v19H1z', 'paper')
  a += path('M15 2h1v1h1v1h1v1h1v1h-4z', 'paper')
  for (let i = 0; i < 13; i++) a += box(7 + (i % 2), i + 1, 2, 1)
  a += box(6, 14, 5, 5) + box(7, 16, 3, 2, 'paper') + dots(19, 1, 1, 25) + dots(1, 17, 19, 8)
  return a
}
function parcel() {
  const streak = box(0, 0, 1, 5) + box(4, 1, 1, 2) + box(24, -2, 1, 6) + box(29, 1, 1, 2)
  let a = group(13, 1, 1, streak) + group(18, 6, 1, documentArt())
  a += path(
    'M0 39h1v-2h1v-2h1v-2h1v-2h1v-2h1v-2h1v-2h8v2H9v2H8v2H7v2H6v2H5v2H4v1h15v2h1v2h16v-2h1v-2h15v-1h-1v-2h-1v-2h-1v-2h-1v-2h-1v-2h-6v-2h8v2h1v2h1v2h1v2h1v2h1v2h1v2h1v12H0z',
  )
  a +=
    path('M2 40h15v2h1v2h20v-2h1v-2h15v9H2z', 'paper') +
    dots(52, 2, 2, 47) +
    dots(1, 7, 53, 40) +
    dots(24, 1, 16, 34)
  return a
}
function zipper(cx, cy, scale = 2) {
  return glyph(cx - 10 * scale, cy - 13 * scale, scale, documentArt())
}
function symbol(name) {
  switch (name) {
    case 'theme':
      return path(
        'M5 0h6v1h2v1h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1H5v-1H3v-1H2v-1H1v-2H0V5h1V3h1V2h1V1h2zM8 2H5v1H4v1H3v1H2v6h1v1h1v1h1v1h3z',
        'ink',
        'fill-rule="evenodd"',
      )
    case 'pause':
      return box(3, 2, 4, 12) + box(10, 2, 4, 12)
    case 'play':
      return path('M3 1v14h2v-1h2v-2h2v-1h2v-1h2V9h2V7h-2V6h-2V5H9V4H7V2H5V1z')
    case 'devices':
      return (
        box(0, 2, 13, 10) +
        box(2, 4, 9, 6, 'paper') +
        box(9, 5, 8, 11, 'paper') +
        box(10, 6, 6, 10) +
        box(11, 7, 4, 7, 'paper') +
        box(3, 13, 5, 2)
      )
    case 'plus':
      return box(7, 1, 2, 14) + box(1, 7, 14, 2)
    case 'tick':
      return path('M0 8h2v2h2v2h2v-2h2V8h2V6h2V4h2V2h2v4h-2v2h-2v2h-2v2H8v2H6v2H4v-2H2v-2H0z')
    case 'help':
      return path('M3 0h8v1h2v2h1v4h-2v2h-2v1H9v2H6V8h2V7h2V5h1V3H4v2H1V2h2z') + box(6, 14, 3, 2)
    case 'wifi':
      return box(0, 12, 2, 4) + box(4, 8, 2, 8) + box(8, 4, 2, 12) + box(12, 0, 2, 16)
    default:
      return ''
  }
}

let phase = 'running'
export function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 16 16" class="icon">' + symbol(name) + '</svg>'
}
export function logo() {
  return '<svg aria-hidden="true" viewBox="0 0 118 20" class="logo">' + wordmark(59, 0) + '</svg>'
}
function device(cx, kind) {
  return kind === 'phone' ? glyph(cx - 28, 95, 2, handset()) : glyph(cx - 64, 95, 2, laptop())
}
function transferArt(w, source, destination) {
  const left = 144,
    right = w - 144,
    mid = w / 2
  let r = device(left, source) + device(right, destination)
  const a = left + 87,
    b = right - 69
  const docX = mid + 8
  for (let x = a; x < b - 6; x += 12) if (x < docX - 64 || x > docX + 34) r += box(x, 145, 5, 3)
  r += glyph(b - 8, 139, 1, path('M0 0h3v2h2v2h2v2h2v3H7v2H5v2H3v2H0v-3h2v-2h2V8h2V7H4V5H2V3H0z'))
  r += group(
    0,
    0,
    1,
    zipper(docX, 142, 2) +
      box(docX - 55, 132, 24, 2) +
      box(docX - 46, 141, 15, 2) +
      box(docX - 59, 150, 28, 2),
    'class="packet"',
  )
  return r
}

export function illustration(kind, state, source, destination) {
  phase = state
  const body =
    kind === 'route'
      ? transferArt(700, source, destination)
      : kind === 'inbox'
        ? glyph(0, 0, 3, parcel())
        : device(70, kind)
  const bounds = kind === 'route' ? '0 87 700 118' : kind === 'inbox' ? '0 0 168 156' : '0 88 140 116'
  return '<svg class="art ' + kind + '" viewBox="' + bounds + '" aria-hidden="true">' + body + '</svg>'
}
