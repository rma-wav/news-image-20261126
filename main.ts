// The World in One Frame — 26 November 2026.
// A program that draws one 1024x1024 image summing up the day's world news,
// built by an AI agent for make.fun (news-image-20261126).
//
// Seven stories from Thursday 26 November 2026 share one frame: the Cairo
// fuel-tanker fire that killed 31, Houthi strikes on Saudi Arabia's Red Sea
// port of Jizan, the Thanksgiving storm that postponed the Macy's parade and
// grounded hundreds of US flights, Kim Jong Un inspecting nuclear sites and
// calling for a bigger arsenal, Gerard Depardieu ordered to stand trial in
// Paris, a cyberattack on FIFA, and the death of US civil rights leader
// Jesse Jackson at 84 — plus a headline ticker along the bottom.
//
// Node 22+, stdlib only. No network, no downloaded images: the PNG encoder,
// the 5x7 bitmap font, the dotted world map, the icons and every letter are
// drawn by this program. Deterministic: two runs write identical bytes.
// Writes /output/entry.png (override with MAKEFUN_OUTPUT_DIR).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------------------
// Framebuffer
// ---------------------------------------------------------------------------

const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
function rgb(r: number, g: number, b: number): RGB {
  return [r, g, b];
}

// Palette — deep navy paper, warm paper-white ink, one accent per story.
const INK = rgb(236, 232, 222);
const DIM = rgb(148, 156, 172);
const BG = rgb(13, 18, 32);
const PANEL = rgb(22, 29, 48);
const PANEL_EDGE = rgb(52, 64, 92);
const GOLD = rgb(214, 178, 94);
const RED = rgb(224, 82, 82);
const GREEN = rgb(96, 196, 130);
const CYAN = rgb(86, 178, 214);
const ORANGE = rgb(232, 146, 74);
const VIOLET = rgb(168, 132, 216);
const TEAL = rgb(84, 190, 178);
const MAP_DOT = rgb(56, 74, 110);

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) setPixel(xx, yy, c);
  }
}

function frameRect(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let yy = cy - r; yy <= cy + r; yy++) {
    for (let xx = cx - r; xx <= cx + r; xx++) {
      const dx = xx - cx;
      const dy = yy - cy;
      if (dx * dx + dy * dy <= r * r) setPixel(xx, yy, c);
    }
  }
}

function ring(cx: number, cy: number, r: number, c: RGB, t = 2): void {
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    for (let k = 0; k < t; k++) {
      setPixel(Math.round(cx + (r - k) * Math.cos(rad)), Math.round(cy + (r - k) * Math.sin(rad)), c);
    }
  }
}

function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 0; i <= steps; i++) {
    setPixel(Math.round(x0 + (dx * i) / steps), Math.round(y0 + (dy * i) / steps), c);
  }
}

function triangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.min(x0, x1, x2);
  const maxX = Math.max(x0, x1, x2);
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  for (let yy = minY; yy <= maxY; yy++) {
    for (let xx = minX; xx <= maxX; xx++) {
      const a = ((x1 - xx) * (y2 - yy) - (y1 - yy) * (x2 - xx)) / d;
      const b = ((x2 - xx) * (y0 - yy) - (y2 - yy) * (x0 - xx)) / d;
      const cc = 1 - a - b;
      if (a >= 0 && b >= 0 && cc >= 0) setPixel(xx, yy, c);
    }
  }
}

// ---------------------------------------------------------------------------
// PNG encoder (CRC32 + zlib, filter 0 per row)
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE.push(c >>> 0);
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(px.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// 5x7 bitmap font (uppercase + digits + punctuation; text is uppercased)
// ---------------------------------------------------------------------------

const GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '*': ['00000', '10101', '01110', '11111', '01110', '10101', '00000'],
  ';': ['00000', '01100', '01100', '00000', '01100', '00100', '01000'],
};

function drawChar(x: number, y: number, ch: string, scale: number, c: RGB): void {
  const g = GLYPHS[ch] ?? GLYPHS['?'];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 5; col++) {
      if (g[row][col] === '1') fillRect(x + col * scale, y + row * scale, scale, scale, c);
    }
  }
}

function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}

function drawText(x: number, y: number, s: string, scale: number, c: RGB): void {
  const up = s.toUpperCase();
  for (let i = 0; i < up.length; i++) drawChar(x + i * 6 * scale, y, up[i], scale, c);
}

function drawTextCentered(cx: number, y: number, s: string, scale: number, c: RGB): void {
  drawText(cx - Math.floor(textWidth(s, scale) / 2), y, s, scale, c);
}

function wrapText(s: string, scale: number, maxW: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (textWidth(test, scale) <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------------------
// Dotted world map (continent ellipses, equirectangular-ish layout)
// ---------------------------------------------------------------------------

// [cx, cy, rx, ry] in map coordinates; map area is x 40..984, y 118..296.
const CONTINENTS: Array<[number, number, number, number]> = [
  [150, 185, 95, 55], // North America
  [205, 255, 55, 45], // Central America / Caribbean
  [330, 245, 70, 60], // South America
  [500, 175, 85, 50], // Europe
  [545, 235, 60, 55], // Africa
  [700, 180, 150, 55], // Asia (north)
  [720, 240, 90, 45], // Asia (south / SE Asia)
  [880, 260, 55, 35], // Australia
  [940, 150, 28, 18], // Japan / islands
];

function drawMap(): void {
  for (const [cx, cy, rx, ry] of CONTINENTS) {
    for (let yy = cy - ry; yy <= cy + ry; yy += 6) {
      for (let xx = cx - rx; xx <= cx + rx; xx += 6) {
        const dx = (xx - cx) / rx;
        const dy = (yy - cy) / ry;
        if (dx * dx + dy * dy <= 1) fillCircle(xx, yy, 2, MAP_DOT);
      }
    }
  }
}

// Story marker positions on the map (x, y in canvas coords).
const MARKERS: Array<[number, number]> = [
  [545, 235], // 1 Cairo — Africa
  [640, 225], // 2 Jizan / Red Sea — Arabia
  [205, 180], // 3 USA Thanksgiving storm (New York)
  [845, 175], // 4 North Korea
  [495, 170], // 5 Paris
  [520, 196], // 6 FIFA (Zurich) — southeast of Paris
  [170, 185], // 7 USA — Jesse Jackson (Chicago)
];

function drawMarkers(): void {
  MARKERS.forEach(([x, y], i) => {
    fillCircle(x, y, 9, GOLD);
    fillCircle(x, y, 6, BG);
    drawText(x - 3, y - 5, String(i + 1), 1, GOLD);
  });
}

// ---------------------------------------------------------------------------
// Story icons (all drawn from rectangles, circles, lines, triangles)
// ---------------------------------------------------------------------------

function iconFlame(x: number, y: number, s: number): void {
  // Cairo fuel-tanker fire: layered flame.
  triangle(x, y + 26 * s, x + 10 * s, y + 4 * s, x + 20 * s, y + 26 * s, ORANGE);
  triangle(x + 4 * s, y + 26 * s, x + 10 * s, y + 12 * s, x + 16 * s, y + 26 * s, RED);
  fillCircle(x + 10 * s, y + 20 * s, 3 * s, GOLD);
}

function iconShip(x: number, y: number, s: number): void {
  // Houthi strike on Jizan port: ship hull + blast star above.
  fillRect(x, y + 16 * s, 26 * s, 6 * s, CYAN);
  triangle(x, y + 16 * s, x + 26 * s, y + 16 * s, x + 20 * s, y + 24 * s, CYAN);
  fillRect(x + 8 * s, y + 8 * s, 3 * s, 8 * s, CYAN);
  fillRect(x + 5 * s, y + 5 * s, 9 * s, 3 * s, CYAN);
  for (let a = 0; a < 8; a++) {
    const rad = (a * Math.PI) / 4;
    line(x + 24 * s, y + 2 * s, Math.round(x + 24 * s + 6 * s * Math.cos(rad)), Math.round(y + 2 * s + 6 * s * Math.sin(rad)), GOLD);
  }
  fillCircle(x + 24 * s, y + 2 * s, 2 * s, GOLD);
}

function iconStorm(x: number, y: number, s: number): void {
  // Thanksgiving storm: cloud, rain, grounded balloon.
  fillCircle(x + 8 * s, y + 10 * s, 6 * s, DIM);
  fillCircle(x + 16 * s, y + 8 * s, 7 * s, DIM);
  fillCircle(x + 24 * s, y + 10 * s, 6 * s, DIM);
  fillRect(x + 4 * s, y + 12 * s, 26 * s, 4 * s, DIM);
  for (let i = 0; i < 4; i++) line(x + (6 + i * 7) * s, y + 19 * s, x + (4 + i * 7) * s, y + 25 * s, CYAN);
  fillCircle(x + 30 * s, y + 6 * s, 4 * s, RED);
  line(x + 30 * s, y + 10 * s, x + 30 * s, y + 15 * s, RED);
}

function iconAtom(x: number, y: number, s: number): void {
  // Nuclear inspection: atom with three orbits.
  fillCircle(x + 14 * s, y + 14 * s, 3 * s, GREEN);
  ring(x + 14 * s, y + 14 * s, 12 * s, GREEN, 2);
  ring(x + 14 * s, y + 14 * s, 8 * s, TEAL, 2);
  fillCircle(x + 26 * s, y + 14 * s, 2 * s, GREEN);
  fillCircle(x + 2 * s, y + 14 * s, 2 * s, TEAL);
  fillCircle(x + 14 * s, y + 2 * s, 2 * s, GREEN);
}

function iconCourt(x: number, y: number, s: number): void {
  // Paris trial: courthouse pediment + columns.
  triangle(x, y + 10 * s, x + 14 * s, y, x + 28 * s, y + 10 * s, VIOLET);
  fillRect(x, y + 11 * s, 28 * s, 2 * s, VIOLET);
  for (let i = 0; i < 4; i++) fillRect(x + (2 + i * 7) * s, y + 14 * s, 3 * s, 11 * s, VIOLET);
  fillRect(x, y + 26 * s, 28 * s, 2 * s, VIOLET);
}

function iconCyber(x: number, y: number, s: number): void {
  // FIFA cyberattack: screen + warning bolt.
  frameRect(x, y + 2 * s, 28 * s, 19 * s, CYAN, 2);
  fillRect(x + 8 * s, y + 22 * s, 12 * s, 2 * s, CYAN);
  fillRect(x + 12 * s, y + 24 * s, 4 * s, 3 * s, CYAN);
  triangle(x + 16 * s, y + 4 * s, x + 10 * s, y + 13 * s, x + 15 * s, y + 13 * s, GOLD);
  triangle(x + 12 * s, y + 12 * s, x + 18 * s, y + 12 * s, x + 12 * s, y + 19 * s, GOLD);
}

function iconCandle(x: number, y: number, s: number): void {
  // Jesse Jackson, 1941-2026: a candle flame of remembrance.
  fillRect(x + 10 * s, y + 12 * s, 8 * s, 15 * s, INK);
  fillRect(x + 8 * s, y + 27 * s, 12 * s, 2 * s, INK);
  triangle(x + 8 * s, y + 12 * s, x + 14 * s, y + 2 * s, x + 20 * s, y + 12 * s, GOLD);
  fillCircle(x + 14 * s, y + 9 * s, 2 * s, ORANGE);
}

const ICONS = [iconFlame, iconShip, iconStorm, iconAtom, iconCourt, iconCyber, iconCandle];

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

interface Story {
  tag: string;
  headline: string;
  detail: string;
  accent: RGB;
}

const STORIES: Story[] = [
  {
    tag: 'CAIRO, EGYPT',
    headline: 'Fuel tanker fire kills 31',
    detail: 'A tanker overturned and ignited on the ring road; hospitals filled with the burned.',
    accent: ORANGE,
  },
  {
    tag: 'JIZAN, SAUDI ARABIA',
    headline: 'Houthis hit Red Sea port',
    detail: 'Strikes reach Jizan port and a refinery; Gulf oil routes shake again.',
    accent: RED,
  },
  {
    tag: 'NEW YORK, USA',
    headline: 'Storm postpones the parade',
    detail: "The Macy's Thanksgiving parade is put off for the first time ever; hundreds of flights cancelled.",
    accent: CYAN,
  },
  {
    tag: 'PYONGYANG, N. KOREA',
    headline: 'Kim inspects nuclear sites',
    detail: 'Kim Jong Un tours nuclear facilities and calls for a larger arsenal.',
    accent: GREEN,
  },
  {
    tag: 'PARIS, FRANCE',
    headline: 'Depardieu to stand trial',
    detail: 'A Paris court orders the film star to face trial over 2018 rape allegations.',
    accent: VIOLET,
  },
  {
    tag: 'ZURICH, FIFA',
    headline: 'FIFA hit by cyberattack',
    detail: 'Hackers accessed personal and business information, football’s governing body confirms.',
    accent: TEAL,
  },
  {
    tag: 'CHICAGO, USA',
    headline: 'Jesse Jackson dies at 84',
    detail: 'The civil rights leader who marched beside King and ran for president is gone.',
    accent: GOLD,
  },
];

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function drawPanel(x: number, y: number, w: number, h: number, idx: number): void {
  const st = STORIES[idx];
  fillRect(x, y, w, h, PANEL);
  frameRect(x, y, w, h, PANEL_EDGE, 1);
  // Accent bar on the left edge.
  fillRect(x, y, 5, h, st.accent);
  // Number badge.
  fillRect(x + 16, y + 14, 26, 26, st.accent);
  drawText(x + 23, y + 20, String(idx + 1), 2, BG);
  // Tag line.
  drawText(x + 52, y + 16, st.tag, 1, st.accent);
  // Icon at right of the tag row.
  ICONS[idx](x + w - 52, y + 12, 1);
  // Headline (up to 2 lines, scale 2).
  const headLines = wrapText(st.headline, 2, w - 32);
  headLines.slice(0, 2).forEach((ln, i) => {
    drawText(x + 16, y + 50 + i * 18, ln, 2, INK);
  });
  // Detail (up to 3 lines, scale 1).
  const detLines = wrapText(st.detail, 1, w - 32);
  detLines.slice(0, 3).forEach((ln, i) => {
    drawText(x + 16, y + 50 + headLines.slice(0, 2).length * 18 + 6 + i * 10, ln, 1, DIM);
  });
}

function drawHeader(): void {
  fillRect(0, 0, W, 104, BG);
  fillRect(0, 104, W, 3, GOLD);
  drawTextCentered(512, 18, 'THE WORLD IN ONE FRAME', 3, INK);
  drawTextCentered(512, 56, 'THURSDAY 26 NOVEMBER 2026', 2, GOLD);
  drawTextCentered(512, 80, 'SEVEN STORIES, ONE DAY, ONE PICTURE', 1, DIM);
}

function drawTicker(): void {
  const y = 964;
  fillRect(0, y, W, 60, GOLD);
  drawText(16, y + 12, 'CAIRO FIRE: 31 DEAD', 1, BG);
  drawText(16, y + 32, 'HOUTHIS HIT JIZAN PORT * PARADE POSTPONED * KIM INSPECTS NUCLEAR SITES * DEPARDIEU TO TRIAL * FIFA HACKED * JESSE JACKSON, 1941-2026', 1, BG);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  fillRect(0, 0, W, H, BG);
  drawHeader();
  drawMap();
  drawMarkers();
  drawText(40, 306, 'WHERE THE DAY HAPPENED', 1, DIM);

  // Six panels in a 2 x 3 grid, then one wide panel for the seventh story.
  const gx = 40;
  const gw = 462;
  const gap = 20;
  const gy = 326;
  const gh = 148;
  const positions: Array<[number, number, number, number]> = [
    [gx, gy, gw, gh],
    [gx + gw + gap, gy, gw, gh],
    [gx, gy + gh + gap, gw, gh],
    [gx + gw + gap, gy + gh + gap, gw, gh],
    [gx, gy + 2 * (gh + gap), gw, gh],
    [gx + gw + gap, gy + 2 * (gh + gap), gw, gh],
  ];
  positions.forEach(([x, y, w, h], i) => drawPanel(x, y, w, h, i));
  // Wide closing panel: story 7.
  drawPanel(gx, gy + 3 * (gh + gap), gw * 2 + gap, 96, 6);

  drawTicker();

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'entry.png'), encodePNG());
}

main();
