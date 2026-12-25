// Generates three short synthetic WAV files so the self-check needs no real music.
// Usage: node scripts/make-demo-library.mjs <folder>
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RATE = 22050;
const SECONDS = 20;
const TRACKS = [
  { file: 'cadence-test-one.wav', title: 'First Light', notes: [220, 277.18, 329.63] },
  { file: 'cadence-test-two.wav', title: 'Second Wind', notes: [196, 246.94, 293.66] },
  { file: 'cadence-test-three.wav', title: null, notes: [174.61, 220, 261.63] },
];

function chunk(id, body) {
  const header = Buffer.alloc(8);
  header.write(id, 0, 'ascii');
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body, Buffer.alloc(body.length % 2)]);
}

function wav({ title, notes }) {
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0); // PCM
  format.writeUInt16LE(1, 2); // mono
  format.writeUInt32LE(RATE, 4);
  format.writeUInt32LE(RATE * 2, 8);
  format.writeUInt16LE(2, 12);
  format.writeUInt16LE(16, 14);

  const data = Buffer.alloc(RATE * SECONDS * 2);
  for (let i = 0; i < RATE * SECONDS; i += 1) {
    const t = i / RATE;
    const swell = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.7));
    const sample = notes.reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * t), 0) / notes.length;
    data.writeInt16LE(Math.round(sample * swell * 9000), i * 2);
  }

  const tags = title
    ? [chunk('LIST', Buffer.concat([
        Buffer.from('INFO'),
        chunk('INAM', Buffer.from(`${title}\0`)),
        chunk('IART', Buffer.from('Cadence Demo\0')),
      ]))]
    : [];
  return chunk('RIFF', Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', format), ...tags, chunk('data', data)]));
}

const folder = resolve(process.argv[2] ?? 'demo-library');
await mkdir(folder, { recursive: true });
for (const track of TRACKS) await writeFile(join(folder, track.file), wav(track));
console.log(`${pathToFileURL(folder).href}/`);
