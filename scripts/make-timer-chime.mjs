// Synthesizes apps/mobile/assets/sounds/timer-chime.wav: a soft two-note chime (E6 then A6), 1.1 s, 22.05 kHz mono
// 16-bit. Pure sine tones with a fast attack and exponential decay, so it is original and license-free.
// Run from the repo root: node scripts/make-timer-chime.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { Buffer } from 'node:buffer';

const RATE = 22050;
const LEN = 1.1;
const notes = [
  { f: 1318.51, start: 0, amp: 0.45 },
  { f: 1760.0, start: 0.18, amp: 0.4 },
];
const n = Math.floor(RATE * LEN);
const samples = new Int16Array(n);
for (let i = 0; i < n; i++) {
  const t = i / RATE;
  let v = 0;
  for (const { f, start, amp } of notes) {
    const dt = t - start;
    if (dt < 0) continue;
    const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 4.5);
    v += amp * env * (Math.sin(2 * Math.PI * f * dt) + 0.15 * Math.sin(2 * Math.PI * 2 * f * dt));
  }
  const fadeOut = Math.min(1, (LEN - t) / 0.05);
  samples[i] = Math.round(Math.max(-1, Math.min(1, v * fadeOut)) * 0.8 * 32767);
}
const data = Buffer.from(samples.buffer);
const h = Buffer.alloc(44);
h.write('RIFF', 0);
h.writeUInt32LE(36 + data.length, 4);
h.write('WAVEfmt ', 8);
h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20);
h.writeUInt16LE(1, 22);
h.writeUInt32LE(RATE, 24);
h.writeUInt32LE(RATE * 2, 28);
h.writeUInt16LE(2, 32);
h.writeUInt16LE(16, 34);
h.write('data', 36);
h.writeUInt32LE(data.length, 40);
mkdirSync('apps/mobile/assets/sounds', { recursive: true });
writeFileSync('apps/mobile/assets/sounds/timer-chime.wav', Buffer.concat([h, data]));
