// One set of brushes per scarf. Colors are edge, fabric, highlight and fold.
const dark = [
  ['#ff7958','#f3382f','#ffbb79','#b32930'],
  ['#4cd6de','#00a7bf','#abf9f2','#07678b'],
  ['#ffc264','#ef8d22','#ffe198','#ad5413'],
  ['#bc9bff','#9467e9','#edceff','#673ab6']
].map(brushes)
const light = [
  ['#f14e2f','#e1342e','#ff9051','#b32427'],
  ['#00a3ae','#008f9e','#4ed7d8','#03596f'],
  ['#d88711','#d56913','#ffb946','#933d0a'],
  ['#8858dc','#7846cb','#b48afa','#54288c']
].map(brushes)

function brushes([coral, scarlet, apricot, fold]) {
  const pi = Math.PI, { sin, cos, min, max, abs } = Math
  const clamp = x => min(1, max(0, x))
  const lerp = (a, b, k) => a + (b - a) * k
  const ease = x => (x = clamp(x), x * x * (3 - 2 * x))
  const ink = '#101221', coat = '#394360', silver = '#a5b6dc'

  function stroke(c, x, y, u, v, color, thickness) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.strokeStyle = color
    c.lineWidth = thickness
    c.stroke()
  }

  function dot(c, x, y, rx, ry, color) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, 2 * pi)
    c.fill()
  }

  function arc(c, radius, angle, extent, width, color) {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    c.arc(0, 0, radius, angle - extent, angle + extent)
    c.stroke()
  }

  // Keep voice accents outside the crop and leave the lower part free for names.
  function voice(c, p, t, amp, k, still) {
    if (k <= 0) return
    c.save()
    c.translate(p.x, p.y)
    c.globalAlpha *= k
    const u = min(1.22, max(.82, p.r / 41))
    for (const a of [pi, 0]) {
      const drift = still ? 0 : .055 * sin(t * 6 + a)
      arc(c, p.r + 4 * u, a + drift, .46 + amp * .32, u * (2.4 + amp * 1.4), coral)
      arc(c, p.r + (7.2 + 2.2 * amp) * u, a - drift, .1 + amp * .29, 1.6 * u, apricot)
      const s = a + drift + (a ? 1 : -1) * (.6 + amp * .32)
      dot(c, cos(s) * (p.r + 4 * u), sin(s) * (p.r + 4 * u), 1.45 * u, 1.45 * u, coral)
    }
    c.restore()
  }

  // The scarf trails the shoulders, with more slack after each landing.
  function silk(c, t, air, settle) {
    const len = 17 + 33 * air + 9 * settle
    const y = f => -12 + f * (3 - 4 * air)
      + (1.9 + 1.7 * air + 1.3 * settle) * sin(7 * f - 6 * t) * f
    c.beginPath()
    for (let j = 0; j <= 20; j++) {
      const f = j / 20
      c.lineTo(-4 - f * len, y(f) - 2 + .8 * f)
    }
    c.lineTo(-4 - len + 3, y(1))
    for (let j = 20; j >= 0; j--) {
      const f = j / 20
      c.lineTo(-4 - f * len, y(f) + 2.1 - .4 * f)
    }
    c.closePath()
    const color = c.createLinearGradient(-4, 0, -4 - len, 0)
    color.addColorStop(0, fold)
    color.addColorStop(.5, scarlet)
    color.addColorStop(1, coral)
    c.fillStyle = color
    c.fill()
    c.beginPath()
    c.moveTo(-5, -13)
    c.quadraticCurveTo(-12, -8, -18 - 12 * air, -4 + sin(6 * t))
    c.lineTo(-11, -11)
    c.fillStyle = scarlet
    c.fill()
  }

  // Local coordinates in a 28-unit figure. The heel is the origin.
  function ninja(c, p, t, dir, scale, still, ghost) {
    const {x, y, air, squat, settle} = p
    c.save()
    c.translate(x, y)
    c.scale(dir * scale, scale)
    c.rotate(.06 + air * .54 + squat * .17)
    c.scale(1 + squat * .07, 1 - squat * .24 - air * .11)
    if (!ghost) {
      // Let the scarf stream behind the leap, clear of the row above.
      c.save()
      c.rotate(-.42 * air)
      silk(c, t, air, settle)
      c.restore()
    }
    for (const side of [-1, 1]) {
      const knee = (4 + squat * 2.2) * side - 1.2 * air
      const heel = (3.8 + squat) * side - air * 4.6
      const ky = -3.5 - (side > 0 ? 3.6 : .3) * air
      const hy = -.7 - (side > 0 ? 2 : 3.7) * air
      stroke(c, side * 1.5, -6.8, knee, ky, silver, 4.6)
      stroke(c, knee, ky, heel, hy, silver, 3.9)
      stroke(c, side * 1.5, -6.8, knee, ky, coat, 3.7)
      stroke(c, knee, ky, heel, hy, '#252d48', 3)
      stroke(c, heel, hy, heel + 1.9, hy, ink, 2.6)
    }
    // The pommel peeks out behind the collar.
    stroke(c, -5, -9, -12, -18, '#141628', 3.2)
    stroke(c, -11.9, -17.7, -12.4, -18.5, apricot, 2.6)
    stroke(c, -10.4, -11.8, -6.2, -15.1, apricot, 1.3)
    dot(c, 0, -8.4, 5.7, 5.6, '#909ec3')
    dot(c, 0, -8.4, 5.2, 5.3, coat)
    stroke(c, -4.5, -6, 4.6, -6.5, scarlet, 2.1)
    stroke(c, 1.7, -6.4, 2.4, -6.4, apricot, 2)
    for (const side of [-1, 1]) {
      const sx = side * 4
      const ex = sx + 2 * side + (side > 0 ? 2 : -3) * air
      const ey = -7.5 - air * 2
      const hand = side > 0 ? 5.8 + 5 * air : -1.1 - 10.5 * air
      const palm = side > 0 ? -11 - air * 2.7 - settle * 2 : -10 + air
      stroke(c, sx, -11, ex, ey, silver, 4.2)
      stroke(c, ex, ey, hand, palm, silver, 3.9)
      stroke(c, sx, -11, ex, ey, '#222841', 3.4)
      stroke(c, ex, ey, hand, palm, '#313b59', 3.1)
      dot(c, hand, palm, 1.8, 1.8, ink)
    }
    stroke(c, -5.8, -12.4, 5, -12.5, scarlet, 4)
    stroke(c, -5.6, -11.7, 2, -11.5, coral, 1.2)
    const lift = still ? 0 : .5 * sin(t * 4) + .4 * settle
    c.translate(0, lift)
    c.rotate(-.12 * air)
    dot(c, -.4, -20, 9.5, 8.5, silver)
    dot(c, -.4, -20, 8.9, 8, '#222a41')
    dot(c, -.2, -22.4, 7.9, 5.4, '#495778')
    stroke(c, -8.4, -22.7, 7.9, -23.2, scarlet, 3.4)
    stroke(c, -6, -23.7, 7, -24.1, coral, 1.1)
    dot(c, -6.9, -22.7, 1.4, 1.4, apricot)
    dot(c, 1.3, -18.6, 7.2, 3.8, '#090f20')
    const blink = still || air > 0 ? 1 : max(.2, min(1, abs(t % 2.91 - 2.55) * 17))
    for (const i of [-1, 1]) {
      c.save()
      c.translate(1.9 + i * 2.9, -18.8)
      c.rotate(-i * (.13 + .35 * air))
      dot(c, 0, 0, 1.31, 1.95 * blink, '#ffefd1')
      c.restore()
    }
    c.restore()
  }

  function petals(c, p, f, size, n, spread) {
    if (f <= 0 || f >= 1) return
    const radius = (1 - (1 - f) ** 3) * spread
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? -1 : 1
      const x = p.x + side * radius * (.45 + .24 * cos(i * 3.81) + .27)
      const y = p.y - (9 + 7 * sin(i * 4.62)) * sin(pi * f) + 5 * f
      c.save()
      c.globalAlpha *= (1 - f ** 1.6) * .94
      c.translate(x, y)
      c.rotate(i + side * f * 5)
      dot(c, 0, 0, size * (1.8 + .8 * cos(i)), size * .95, [coral, scarlet, apricot][i % 3])
      c.restore()
    }
  }

  return function paint(c, {active, prev, reduce, small, facing, age, t, amp}) {
    const scale = small ? 1.4 : 1.92
    const mount = p => ({x:p.x, y:p.y - p.r - 2})
    const dest = mount(active)
    const source = prev ? mount(prev) : dest
    const dist = Math.abs(dest.x - source.x)
    const jump = !reduce && dist > 3
    const dir = jump ? Math.sign(dest.x - source.x) : facing
    const flight = .277 + min(.18, dist * .00062)
    const arrived = jump ? .085 + flight : 0
    const pose = a => {
      const f = jump ? clamp((a - .085) / flight) : 1
      const k = .65 * f + .35 * ease(f)
      const air = f === 1 ? 0 : sin(pi * f)
      const land = a - arrived
      const settle = reduce ? 0 : sin(pi * clamp(land / .24))
      const squat = jump && a < .085 ? sin(pi * clamp(a / .085)) : settle * .77
      return {
        x:lerp(source.x, dest.x, k),
        y:lerp(source.y, dest.y, k) - (small ? 10 : 14) * 4 * f * (1 - f),
        air, settle, squat
      }
    }
    c.save()
    c.lineCap = c.lineJoin = 'round'
    amp = reduce ? .5 : clamp(amp)
    voice(c, active, t, amp, reduce ? 1 : .55 + .45 * ease(age / .2), reduce)
    if (jump && age < arrived + .38) {
      voice(c, prev, t, 0, .6 * (1 - ease(age / .21)), false)
      petals(c, source, (age - .075) / .32, scale, 7, 26 * scale)
      for (const lag of [.108, .063, .03]) {
        const sample = pose(age - lag)
        if (sample.air < .08) continue
        c.globalAlpha = (.43 - lag * 2.8) * sample.air
        ninja(c, sample, t - lag, dir, scale, false, true)
      }
      c.globalAlpha = 1
      petals(c, dest, (age - arrived) / .37, scale, 11, 34 * scale)
    }
    const p = pose(age)
    ninja(c, p, t, dir, scale, reduce, false)
    c.restore()
  }
}

// Local canvases follow the portraits through scrolling, transforms and dialogs.
// Only a handoff temporarily widens a canvas to cover two seats on one row.
const markers = new Map()
const motion = matchMedia('(prefers-reduced-motion: reduce)')
let frame, last = -Infinity, previous, dirty, theme
const outside = new WeakSet()
const viewport = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (isIntersecting) outside.delete(target)
    else outside.add(target)
  }
  if (markers.size && !motion.matches) frame ??= requestAnimationFrame(draw)
})

function fit(m, dx) {
  const { canvas, ctx, r, small } = m
  const top = small ? 58 : 78
  const left = Math.min(0, dx) - 14
  const w = Math.ceil(2 * r + 28 + Math.abs(dx)), h = Math.ceil(top + 2 * r)
  const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(180000 / (w * h)))
  const width = Math.ceil(w * ratio), height = Math.ceil(h * ratio)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  ctx.setTransform(width / w, 0, 0, height / h, 0, 0)
  m.w = w
  m.h = h
  Object.assign(canvas.style, {
    position:'absolute', pointerEvents:'none', top:-top+'px', left:left+'px',
    width:w+'px', height:h+'px'
  })
  m.active = { x:r-left, y:top+r, r }
  m.prev = dx ? { x:r-left+dx, y:top+r, r } : null
}

function layout(now) {
  const seats = [...markers.values()]
  // Read layout together, including the previous seat in the *current* grid.
  for (const m of seats) {
    const rect = m.el.getBoundingClientRect()
    m.r = rect.width / 2
    m.x = rect.left + m.r
    m.y = rect.top
    m.small = innerWidth <= 900
    m.dx = 0
    if (m.from && seats.length === 1 && now - m.start < 930 && !motion.matches) {
      const old = [...document.querySelectorAll('#stage .tile')].find(b => b.dataset.id === m.from)
      const src = old?.querySelector('.face')?.getBoundingClientRect()
      if (src?.width && Math.abs(src.top - m.y) < 6) m.dx = src.left + src.width / 2 - m.x
    }
    if (!m.dx) m.from = null
  }
  for (const m of seats) {
    const row = seats.filter(s => Math.abs(s.y - m.y) < 6)
    if (row.length > 1) {
      const center = row.reduce((sum, s) => sum + s.x, 0) / row.length
      m.facing = m.x > center ? -1 : 1
    } else if (m.dx) m.facing = -Math.sign(m.dx)
    else m.facing ??= m.x > innerWidth / 2 ? -1 : 1
    if (m.canvas.parentNode !== m.el.parentNode) {
      m.el.after(m.canvas)
      if (viewport) viewport.observe(m.canvas)
    }
    fit(m, m.dx)
  }
  dirty = false
}

function refresh() {
  if (!markers.size) return
  dirty = true
  frame ??= requestAnimationFrame(draw)
}

function draw(now) {
  frame = null
  if (document.hidden || !markers.size) return
  const reduce = motion.matches
  if (!reduce && [...markers.values()].some(m => !outside.has(m.canvas))) frame = requestAnimationFrame(draw)
  const interval = 1000 / 30
  if (!dirty && now - last < interval - .5) return
  last = now
  if (dirty) layout(now)
  theme = document.documentElement.dataset.theme
  const palette = theme === 'light' ? light : dark
  for (const m of markers.values()) {
    if (!m.r) continue
    const { ctx, canvas } = m
    if (!reduce && outside.has(canvas)) continue
    m.age = Math.max(0, (now - m.start) / 1000)
    if (m.prev && m.age >= .93) fit(m, 0)
    m.reduce = reduce
    m.t = reduce ? 0 : now / 1000 + m.tone * .94
    ctx.clearRect(0, 0, m.w, m.h)
    palette[m.tone](ctx, m)
  }
}

// Preserve the animation clock when the UI regenerates the stage markup.
// Short gaps in speech keep only an ID, never a detached portrait or canvas.
export function ninjas(speakers) {
  const now = performance.now()
  const count = markers.size
  if (count === 1) previous = { id:markers.keys().next().value, time:now }
  if (speakers.length > 1 || count > 1) previous = null
  for (const [id, m] of markers) {
    if (speakers.some(s => s.id === id)) continue
    if (viewport) viewport.unobserve(m.canvas)
    m.canvas.remove()
    markers.delete(id)
  }
  for (const {id, el, level, tone} of speakers) {
    let m = markers.get(id)
    if (!m) {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      canvas.className = 'ninja'
      canvas.setAttribute('aria-hidden', 'true')
      const from = previous && previous.id !== id && now - previous.time < 700 ? previous.id : null
      m = { canvas, ctx, start:now, from }
      markers.set(id, m)
    }
    if (m.el !== el || m.tone !== tone) dirty = true
    Object.assign(m, {el, amp:level, tone})
  }
  if (!markers.size) {
    if (frame != null) cancelAnimationFrame(frame)
    frame = null
    return
  }
  if (dirty || markers.size !== count || theme !== document.documentElement.dataset.theme) refresh()
}

window.addEventListener('resize', refresh)
document.addEventListener('visibilitychange', refresh)
motion.addEventListener('change', refresh)
