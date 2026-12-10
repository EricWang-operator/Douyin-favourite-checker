import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'

const buildDir = resolve('build')
mkdirSync(buildDir, { recursive: true })

// 1. Write crisp SVG source
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#17192D"/>
      <stop offset="55%" stop-color="#28224A"/>
      <stop offset="100%" stop-color="#4B1D3F"/>
    </linearGradient>
    <linearGradient id="heart" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FF5C8A"/>
      <stop offset="100%" stop-color="#FF2D55"/>
    </linearGradient>
  </defs>
  <rect x="72" y="72" width="880" height="880" rx="200" fill="url(#bg)"/>
  <path d="M512 734C512 734 252 574 252 396C252 310 318 248 398 248C450 248 492 276 512 312C532 276 574 248 626 248C706 248 772 310 772 396C772 574 512 734 512 734Z" fill="url(#heart)"/>
  <polygon points="462,388 462,554 606,471" fill="#FFFFFF"/>
</svg>
`
writeFileSync(join(buildDir, 'icon.svg'), svg, 'utf8')

// 2. Pure-Node 1024x1024 RGBA PNG synthesis (zero external deps)
const WIDTH = 1024
const HEIGHT = 1024
const raw = Buffer.alloc((WIDTH * 4 + 1) * HEIGHT)

function clamp(v, min = 0, max = 1) {
  return v < min ? min : v > max ? max : v
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

function mix(a, b, t) {
  return a + (b - a) * t
}

// Signed distance to a rounded box centered at (0,0)
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r
  const qy = Math.abs(py) - by + r
  const len = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  return len + Math.min(Math.max(qx, qy), 0) - r
}

// Signed distance to triangle (for play glyph)
function sdTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const e0x = bx - ax, e0y = by - ay
  const e1x = cx - bx, e1y = cy - by
  const e2x = ax - cx, e2y = ay - cy
  const v0x = px - ax, v0y = py - ay
  const v1x = px - bx, v1y = py - by
  const v2x = px - cx, v2y = py - cy

  const pq0t = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y))
  const pq0x = v0x - e0x * pq0t, pq0y = v0y - e0y * pq0t
  const pq1t = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y))
  const pq1x = v1x - e1x * pq1t, pq1y = v1y - e1y * pq1t
  const pq2t = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y))
  const pq2x = v2x - e2x * pq2t, pq2y = v2y - e2y * pq2t

  const s = Math.sign(e0x * e2y - e0y * e2x)
  const d0 = pq0x * pq0x + pq0y * pq0y
  const d1 = pq1x * pq1x + pq1y * pq1y
  const d2 = pq2x * pq2x + pq2y * pq2y
  const s0 = s * (v0x * e0y - v0y * e0x)
  const s1 = s * (v1x * e1y - v1y * e1x)
  const s2 = s * (v2x * e2y - v2y * e2x)

  const minD = Math.min(d0, d1, d2)
  const minS = Math.min(s0, s1, s2)
  return -Math.sqrt(minD) * Math.sign(minS)
}

// Heart implicit SDF in normalized coords (y up, centered near 0)
function sdHeart(nx, ny) {
  const x = Math.abs(nx)
  const y = -ny + 0.36
  if (y + x > 1.0) {
    return Math.hypot(x - 0.25, y - 0.75) - Math.SQRT2 / 4
  }
  const d1 = (x - 0.0) ** 2 + (y - 1.0) ** 2
  const k = 0.5 * Math.max(x + y, 0.0)
  const d2 = (x - k) ** 2 + (y - k) ** 2
  return Math.sqrt(Math.min(d1, d2)) * Math.sign(x - y)
}

for (let y = 0; y < HEIGHT; y++) {
  const rowStart = y * (WIDTH * 4 + 1)
  raw[rowStart] = 0 // filter type None
  for (let x = 0; x < WIDTH; x++) {
    const px = x - 512
    const py = y - 512

    // Outer macOS icon squircle-like rounded rect (margin 72px -> half-size 440px, radius 196px)
    const boxDist = sdRoundedBox(px, py, 440, 440, 196)
    const alpha = 1 - smoothstep(-1.5, 1.5, boxDist)
    const idx = rowStart + 1 + x * 4

    if (alpha <= 0.001) {
      raw[idx] = 0
      raw[idx + 1] = 0
      raw[idx + 2] = 0
      raw[idx + 3] = 0
      continue
    }

    // Background diagonal gradient + soft ambient glow
    const grad = clamp((x + y) / (WIDTH + HEIGHT))
    const glow = Math.exp(-((px / 340) ** 2 + ((py + 40) / 340) ** 2))
    let r = mix(23, 75, grad) + glow * 26
    let g = mix(25, 29, grad) + glow * 10
    let b = mix(46, 65, grad) + glow * 34

    // Subtle inner rim highlight
    const rim = smoothstep(-6, -2, boxDist) * (1 - smoothstep(-2, 0, boxDist))
    r = mix(r, 255, rim * 0.14)
    g = mix(g, 255, rim * 0.14)
    b = mix(b, 255, rim * 0.18)

    // Subtle timeline arc dots below heart (3 pills representing years)
    const dotY = py - 275
    const dotOffsets = [-110, 0, 110]
    for (let i = 0; i < dotOffsets.length; i++) {
      const dd = sdRoundedBox(px - dotOffsets[i], dotY, i === 1 ? 36 : 20, 8, 8)
      const da = 1 - smoothstep(-1.2, 1.2, dd)
      if (da > 0) {
        const opacity = i === 1 ? 0.85 : 0.35
        r = mix(r, 255, da * opacity)
        g = mix(g, i === 1 ? 130 : 255, da * opacity)
        b = mix(b, i === 1 ? 168 : 255, da * opacity)
      }
    }

    // Heart shape
    const hDist = sdHeart(px / 430, (py + 28) / 430)
    const hAlpha = 1 - smoothstep(-0.004, 0.004, hDist)
    if (hAlpha > 0) {
      const hg = clamp((px + py + 300) / 600)
      const hr = mix(255, 244, hg)
      const hgCol = mix(106, 45, hg)
      const hb = mix(149, 98, hg)
      r = mix(r, hr, hAlpha)
      g = mix(g, hgCol, hAlpha)
      b = mix(b, hb, hAlpha)
    }

    // Play triangle inside heart
    const tDist = sdTriangle(px, py + 14, -46, -68, -46, 68, 72, 0)
    const tAlpha = 1 - smoothstep(-1.5, 1.5, tDist)
    if (tAlpha > 0) {
      r = mix(r, 255, tAlpha * 0.96)
      g = mix(g, 255, tAlpha * 0.96)
      b = mix(b, 255, tAlpha * 0.96)
    }

    raw[idx] = Math.round(clamp(r / 255) * 255)
    raw[idx + 1] = Math.round(clamp(g / 255) * 255)
    raw[idx + 2] = Math.round(clamp(b / 255) * 255)
    raw[idx + 3] = Math.round(alpha * 255)
  }
}

// CRC32 for PNG chunks
const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(WIDTH, 0)
ihdr.writeUInt32BE(HEIGHT, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0

const compressed = deflateSync(raw, { level: 6 })
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', compressed),
  pngChunk('IEND', Buffer.alloc(0))
])

const pngPath = join(buildDir, 'icon.png')
writeFileSync(pngPath, png)
console.log('Generated', pngPath)

if (process.platform === 'darwin') {
  const iconsetDir = join(buildDir, 'icon.iconset')
  rmSync(iconsetDir, { recursive: true, force: true })
  mkdirSync(iconsetDir, { recursive: true })
  const sizes = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024]
  ]
  for (const [name, size] of sizes) {
    execFileSync('sips', ['-z', String(size), String(size), pngPath, '--out', join(iconsetDir, name)], {
      stdio: 'ignore'
    })
  }
  const icnsPath = join(buildDir, 'icon.icns')
  execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath])
  rmSync(iconsetDir, { recursive: true, force: true })
  console.log('Generated', icnsPath)
}
