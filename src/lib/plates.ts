import type { WeightUnit } from './units'

/** Plates found in most gyms, heaviest first. Values are in the unit named by the key. */
export const PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
}

/** Bar choices: Olympic, women's, technique bar, and none (plates only, e.g. a loaded machine). */
export const BARS: Record<WeightUnit, number[]> = {
  kg: [20, 15, 10, 0],
  lb: [45, 35, 25, 0],
}

const EPS = 1e-6

/**
 * Plates for one side of the bar to make `total`, heaviest first. Greedy is exact for these plate
 * sets. `left` is whatever can't be made (per side), e.g. 101 kg on a 20 kg bar leaves 0.5.
 */
export function platesPerSide(total: number, bar: number, plates: number[]): { plates: number[]; left: number } {
  let side = Math.max(0, (total - bar) / 2)
  const out: number[] = []
  for (const p of plates) {
    while (side + EPS >= p) {
      out.push(p)
      side -= p
    }
  }
  return { plates: out, left: side < EPS ? 0 : Math.round(side * 1000) / 1000 }
}

/** Bar plus both sides. */
export const loadedTotal = (bar: number, side: number[]) => bar + 2 * side.reduce((a, b) => a + b, 0)
