import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// ---------------------------------------------------------------------------
// The sky: built once, as a constant string.
// ---------------------------------------------------------------------------

// The sky's main color and the app's page color are one, so while a switched-to
// session's scene loads, the flat page under it already looks like the sky.
const NIGHT = '#080b1e'

const W = 1600
const H = 1000
const PX = 4 // one "pixel" of the retro grid, in viewBox units

// A small seeded random, so the sky is the same on every load.
let seed = 20261214
const rand = (): number => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T
const snap = (n: number): number => Math.round(n / PX) * PX

const STAR_COLORS = ['#ffffff', '#ffffff', '#dbe7ff', '#bcd4ff', '#fff3c4', '#ffd9ec', '#c9fff4']

function buildStars(): string {
  const parts: string[] = []

  // Faint dust: single pixels that barely twinkle.
  for (let i = 0; i < 170; i++) {
    const x = snap(rand() * W)
    const y = snap(rand() * H)
    const cls = `s t${Math.floor(rand() * 4)} d${Math.floor(rand() * 8)}`
    parts.push(`<rect class="${cls}" x="${x}" y="${y}" width="${PX}" height="${PX}" fill="${pick(STAR_COLORS)}" opacity="0.45"/>`)
  }

  // Bright stars: a plus of five pixels, with a soft core.
  for (let i = 0; i < 34; i++) {
    const x = snap(rand() * W)
    const y = snap(rand() * H)
    const c = pick(STAR_COLORS)
    const cls = `b t${Math.floor(rand() * 4)} d${Math.floor(rand() * 8)}`
    parts.push(
      `<g class="${cls}" fill="${c}" opacity="0.85">` +
        `<rect x="${x}" y="${y}" width="${PX}" height="${PX}"/>` +
        `<rect x="${x - PX}" y="${y}" width="${PX}" height="${PX}" opacity="0.55"/>` +
        `<rect x="${x + PX}" y="${y}" width="${PX}" height="${PX}" opacity="0.55"/>` +
        `<rect x="${x}" y="${y - PX}" width="${PX}" height="${PX}" opacity="0.55"/>` +
        `<rect x="${x}" y="${y + PX}" width="${PX}" height="${PX}" opacity="0.55"/>` +
        `</g>`,
    )
  }

  // A few big sparkles: a long pixel cross.
  for (let i = 0; i < 6; i++) {
    const x = snap(rand() * W)
    const y = snap(rand() * H * 0.8)
    const c = pick(['#ffffff', '#fff3c4', '#dbe7ff'])
    const arm = (dx: number, dy: number, n: number) =>
      `<rect x="${x + dx * n * PX}" y="${y + dy * n * PX}" width="${PX}" height="${PX}" opacity="${(0.8 - n * 0.22).toFixed(2)}"/>`
    const cross = [1, 2, 3].flatMap(n => [arm(1, 0, n), arm(-1, 0, n), arm(0, 1, n), arm(0, -1, n)]).join('')
    parts.push(
      `<g class="k d${Math.floor(rand() * 8)}" fill="${c}">` +
        `<rect x="${x}" y="${y}" width="${PX}" height="${PX}"/>${cross}</g>`,
    )
  }

  return parts.join('')
}

// Shooting stars: each gets its own direction, angle, length, speed, color and
// cycle, from Math.random, so every session's sky throws them differently.
// The trail is a staircase of grid pixels along the angle, so any angle still
// reads as pixel art; the star moves in whole-pixel steps.
const between = (a: number, b: number): number => a + Math.random() * (b - a)

function shooters(count: number): { svg: string; css: string } {
  let svg = ''
  let css = ''

  for (let id = 1; id <= count; id++) {
    const goesRight = Math.random() < 0.5
    const deg = between(12, 68) // below the horizon
    const rad = (deg * Math.PI) / 180
    const dirX = Math.cos(rad) * (goesRight ? 1 : -1)
    const dirY = Math.sin(rad)
    const travel = between(380, 820)
    const dx = Math.round(dirX * travel)
    const dy = Math.round(dirY * travel)
    const x = snap(goesRight ? between(-40, W * 0.65) : between(W * 0.35, W + 40))
    const y = snap(between(-40, H * 0.45))

    // The trail: pixels back along the line, snapped, nearest first, fading.
    const length = Math.round(between(8, 20))
    const seen = new Set<string>()
    let trail = ''
    for (let i = 1; i <= length * 2; i++) {
      const tx = snap(-dirX * i * PX * 1.2)
      const ty = snap(-dirY * i * PX * 1.2)
      const key = `${tx},${ty}`
      if (seen.has(key)) continue
      seen.add(key)
      const fade = 1 - seen.size / (length + 1)
      if (fade <= 0.04) break
      trail += `<rect x="${tx}" y="${ty}" width="${PX}" height="${PX}" opacity="${(fade * 0.9).toFixed(2)}"/>`
    }

    const color = pick(['#fff6d6', '#ffffff', '#d6e6ff', '#ffe0f0', '#d9fff6'])
    const cycle = between(9, 28) // seconds between this star's throws
    const flight = between(0.7, 1.5) // seconds it is in the sky
    const delay = between(0, cycle)
    const end = ((flight / cycle) * 100).toFixed(2)
    const fadeIn = Math.min(0.5, Number(end) / 5).toFixed(2)
    const steps = Math.max(10, Math.round(travel / (PX * 3)))

    svg +=
      `<g transform="translate(${x} ${y})"><g class="sh sh${id}" fill="${color}">` +
      `<rect x="0" y="0" width="${PX * 2}" height="${PX * 2}" fill="#ffffff"/>${trail}</g></g>`
    css +=
      `.sh${id} { animation-name: shoot${id}; animation-duration: ${cycle.toFixed(1)}s; animation-delay: ${delay.toFixed(1)}s; animation-timing-function: steps(${steps}, end); }\n` +
      `@keyframes shoot${id} { 0% { transform: translate(0px, 0px); opacity: 0; } ${fadeIn}% { opacity: 1; } ` +
      `${end}% { transform: translate(${dx}px, ${dy}px); opacity: 0; } 100% { transform: translate(${dx}px, ${dy}px); opacity: 0; } }\n`
  }

  return { svg, css }
}

const SHOOTERS = shooters(7)

const STYLE = `
.s, .b, .k { animation-name: tw; animation-iteration-count: infinite; animation-timing-function: steps(3, end); }
.s { animation-name: twdim; }
.k { animation-name: spark; animation-duration: 6s; }
.t0 { animation-duration: 3.4s; }
.t1 { animation-duration: 4.6s; }
.t2 { animation-duration: 5.8s; }
.t3 { animation-duration: 7.2s; }
.d0 { animation-delay: 0s; } .d1 { animation-delay: -0.9s; } .d2 { animation-delay: -1.7s; } .d3 { animation-delay: -2.6s; }
.d4 { animation-delay: -3.3s; } .d5 { animation-delay: -4.1s; } .d6 { animation-delay: -5.2s; } .d7 { animation-delay: -6.4s; }
@keyframes twdim { 0%, 100% { opacity: 0.45; } 50% { opacity: 0.15; } }
@keyframes tw { 0%, 100% { opacity: 0.85; } 45% { opacity: 0.35; } 60% { opacity: 1; } }
@keyframes spark { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
.sh { opacity: 0; animation-iteration-count: infinite; }
${SHOOTERS.css}`

const SCENE =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges">` +
  `<style>${STYLE}</style>` +
  `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">` +
  `<stop offset="0" stop-color="${NIGHT}"/><stop offset="0.6" stop-color="#0b0f2a"/><stop offset="1" stop-color="#181541"/>` +
  `</linearGradient></defs>` +
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>` +
  buildStars() +
  SHOOTERS.svg +
  `</svg>`

// ---------------------------------------------------------------------------
// The colors around it: deep-night navy, for dark mode only.
// ---------------------------------------------------------------------------

const { theme, problems } = makeColors({
  label: 'Pixel stars',
  only: 'dark',
  roles: { accent: '#8ab4ff', danger: '#ff6b81', success: '#5eead4', warning: '#fcd34d', pro: '#c4a7ff' },
  dark: {
    gray: {
      anchors: {
        'surface-0': NIGHT,
        'surface-1': '#0f1430',
        'surface-2': '#141a3a',
        'surface-3': '#1a2145',
        'text-primary': '#eef1ff',
        'text-secondary': '#c3c9e8',
        'text-muted': '#9aa2c9',
      },
    },
  },
})

const LOOK: ThemeSetArgs = {
  colors: theme,
  backdrop: { scene: 'pixel-stars', glass: { blur: 10, tint: '#0a0e26', opacity: 0.55 } },
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))
    if (unpainted !== undefined) $.ui.toast(unpainted)

    const set = await $.theme.set(LOOK)
    if (!set.isDrawn) $.ui.status(set.reason)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') return next(e)
    const { Svg } = $.ui.resolve(e)

    // Drawn as a plain image, not an interactive frame: it loads faster when
    // the person switches sessions, and its CSS animation still runs.
    return <Svg source={SCENE} alt="A night sky of twinkling pixel stars" />
  })
}
