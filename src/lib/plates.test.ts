import { describe, expect, it } from 'vitest'
import { BARS, loadedTotal, PLATES, platesPerSide } from './plates'

describe('platesPerSide', () => {
  it('loads each side heaviest first', () => {
    expect(platesPerSide(100, 20, PLATES.kg)).toEqual({ plates: [25, 15], left: 0 })
    expect(platesPerSide(142.5, 20, PLATES.kg)).toEqual({ plates: [25, 25, 10, 1.25], left: 0 })
    expect(platesPerSide(225, 45, PLATES.lb)).toEqual({ plates: [45, 45], left: 0 })
  })

  it('reports what cannot be made and handles light loads', () => {
    expect(platesPerSide(101, 20, PLATES.kg)).toEqual({ plates: [25, 15], left: 0.5 })
    expect(platesPerSide(15, 20, PLATES.kg)).toEqual({ plates: [], left: 0 })
    expect(platesPerSide(10, BARS.kg[3], PLATES.kg)).toEqual({ plates: [5], left: 0 })
  })

  it('round-trips with loadedTotal', () => {
    expect(loadedTotal(20, platesPerSide(87.5, 20, PLATES.kg).plates)).toBe(87.5)
  })
})
