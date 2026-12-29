import type { RingResult } from '@aetheris/cad';

/** What a tap does: how strongly it sounds each tone, on the scale of the loudest tap the part has. */
export type Tap = { at: number[]; along: number[]; loudness: number[] };

/** A half-sine push seen at one frequency, 1 for a slow tone. The CLI uses the same mallet. */
export function mallet(hertz: number, contact: number) {
  const x = 2 * hertz * contact;
  return Math.abs(x - 1) < 1e-6 ? Math.PI / 4 : Math.abs(Math.cos(Math.PI * x / 2) / (1 - x * x));
}

/** A tap on one triangle, along the way into the surface. `weights` are the barycentric coordinates of the point. */
export function tap(job: RingResult, corners: readonly number[], weights: readonly number[], along: readonly number[]): Tap {
  const mix = (values: readonly number[], axis: number) => corners.reduce((sum, id, i) => sum + weights[i] * values[3 * id + axis], 0);
  return {
    at: [0, 1, 2].map(axis => mix(job.positions, axis)), along: [...along],
    loudness: job.tones.map((tone, n) => mallet(tone.hertz, job.contact) * [0, 1, 2].reduce((sum, axis) => sum + along[axis] * mix(job.shapes[n], axis), 0)),
  };
}

/** The most that any tap can sound, so that a blow on a still point stays quiet. */
export function loudest(job: RingResult) {
  let most = 0;
  for (let v = 0; v < job.positions.length; v += 3) {
    let sum = 0;
    job.tones.forEach((tone, n) => { sum += mallet(tone.hertz, job.contact) * Math.hypot(job.shapes[n][v], job.shapes[n][v + 1], job.shapes[n][v + 2]); });
    most = Math.max(most, sum);
  }
  return most || 1;
}

/** Mono samples of the tap, each tone dying at the rate of the loss factor. No air, no room. */
export function render(job: RingResult, loudness: readonly number[], scale: number, rate: number, longest = 6) {
  const voices = job.tones.map((tone, n) => ({ hertz: tone.hertz, level: loudness[n] / scale, decay: Math.PI * job.lossFactor * tone.hertz })).filter(v => v.hertz < 0.45 * rate);
  const seconds = voices.length ? Math.min(longest, Math.log(1000) / Math.min(...voices.map(v => v.decay))) : 0.1;
  const samples = new Float32Array(Math.max(1, Math.floor(seconds * rate)));
  for (const { hertz, level, decay } of voices) {
    // A rotating pair instead of a sine for every sample.
    const turn = 2 * Math.PI * hertz / rate, fall = Math.exp(-decay / rate), c = Math.cos(turn) * fall, s = Math.sin(turn) * fall;
    let x = level, y = 0;
    for (let i = 0; i < samples.length; i++) { samples[i] += 0.9 * y; [x, y] = [x * c - y * s, x * s + y * c]; }
  }
  const fade = Math.min(samples.length, Math.floor(rate / 50));
  for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;
  return samples;
}

/** FSharp5 as it is written in a score. */
export const written = (note: string) => note.replace('Sharp', '♯').replace('Flat', '♭');
