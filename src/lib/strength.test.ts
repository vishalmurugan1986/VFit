import { describe, expect, it } from 'vitest'
import type { ExerciseKind, Workout, WorkoutSet } from '../db/types'
import {
  cleanupForFinish,
  e1rm,
  findPRs,
  formatSet,
  formatSetShort,
  repMaxes,
  repsAtPercent,
  roundToStep,
  setLabels,
  setTypePatch,
  volumeRecords,
  previousSets,
  routineFromWorkout,
  withExerciseIds,
  workoutStats,
} from './strength'
import { toKg } from './units'

let n = 0
const set = (weight: number | null, reps: number | null, extra: Partial<WorkoutSet> = {}): WorkoutSet => ({
  id: `s${++n}`,
  weight,
  reps,
  durationSec: null,
  done: true,
  ...extra,
})

const workout = (id: string, startedAt: number, exercises: Record<string, WorkoutSet[]>, finished = true): Workout =>
  withExerciseIds({
    id,
    name: id,
    startedAt,
    finishedAt: finished ? startedAt + 3_600_000 : null,
    exercises: Object.entries(exercises).map(([exerciseId, sets]) => ({ id: `${id}-${exerciseId}`, exerciseId, sets })),
    exerciseIds: [],
  })

const kind = (k: ExerciseKind) => () => k

describe('e1rm', () => {
  it('uses the Epley formula and takes singles as-is', () => {
    expect(e1rm(100, 1)).toBe(100)
    expect(e1rm(100, 10)).toBeCloseTo(133.33, 2)
    expect(e1rm(0, 5)).toBe(0)
    expect(e1rm(100, 0)).toBe(0)
  })
})

describe('workoutStats', () => {
  it('counts completed working sets and volume, ignoring warm-ups', () => {
    const w = workout('a', 0, {
      bench: [set(40, 10, { warmup: true }), set(60, 8), set(60, 8), set(60, 6, { done: false })],
    })
    const s = workoutStats(w)
    expect(s.sets).toBe(2)
    expect(s.volumeKg).toBe(960)
    expect(s.durationSec).toBe(3600)
  })
})

describe('cleanupForFinish', () => {
  it('keeps sets with reps (ticked or not) and drops empty sets and exercises', () => {
    const w = workout(
      'a',
      0,
      {
        bench: [set(60, 8), set(60, 8, { done: false }), set(null, null, { done: false })],
        squat: [set(null, null, { done: false })],
      },
      false,
    )
    const c = cleanupForFinish(w, kind('weight'))
    expect(c.exerciseIds).toEqual(['bench'])
    expect(c.exercises[0].sets).toHaveLength(2)
    expect(c.exercises[0].sets.every((s) => s.done)).toBe(true)
  })

  it('uses time for timed exercises', () => {
    const w = workout('a', 0, { plank: [set(null, null, { durationSec: 60, done: false }), set(null, null, { done: false })] }, false)
    expect(cleanupForFinish(w, kind('time')).exercises[0].sets).toHaveLength(1)
  })
})

describe('previousSets', () => {
  it('returns the latest earlier finished session for that exercise', () => {
    const old = workout('old', 1000, { bench: [set(50, 8)] })
    const recent = workout('recent', 2000, { bench: [set(55, 8), set(55, 7)] })
    const unfinished = workout('open', 2500, { bench: [set(99, 1)] }, false)
    const current = workout('now', 3000, { bench: [] }, false)
    const all = [old, recent, unfinished, current]
    expect(previousSets('bench', all, 3000, 'now')?.map((s) => s.weight)).toEqual([55, 55])
    expect(previousSets('bench', all, 1500)?.map((s) => s.weight)).toEqual([50])
    expect(previousSets('squat', all, 3000)).toBeNull()
  })
})

describe('findPRs', () => {
  it('flags the sets that beat every earlier session', () => {
    const before = workout('b', 1000, { bench: [set(80, 5), set(70, 10)] }) // best e1RM 93.3, heaviest 80
    const now = workout('n', 2000, { bench: [set(82.5, 3), set(75, 10), set(60, 12)] })
    const [heavy, strong, light] = now.exercises[0].sets
    const prs = findPRs(now, [before, now], kind('weight'))
    expect(prs.get(heavy.id)).toEqual(['weight'])
    expect(prs.get(strong.id)).toEqual(['e1rm'])
    expect(prs.has(light.id)).toBe(false)
  })

  it("sets no records on an exercise's first session", () => {
    const first = workout('f', 1000, { bench: [set(100, 5)] })
    expect(findPRs(first, [first], kind('weight')).size).toBe(0)
  })

  it('ignores warm-ups and workouts that came later', () => {
    const before = workout('b', 1000, { pullup: [set(null, 10)] })
    const now = workout('n', 2000, { pullup: [set(null, 15, { warmup: true }), set(null, 11)] })
    const later = workout('l', 3000, { pullup: [set(null, 20)] })
    const prs = findPRs(now, [before, now, later], kind('bodyweight'))
    expect(prs.size).toBe(1)
    expect(prs.get(now.exercises[0].sets[1].id)).toEqual(['reps'])
  })
})

describe('routineFromWorkout', () => {
  it('uses working-set count and the most common reps', () => {
    const w = workout('a', 0, { bench: [set(40, 10, { warmup: true }), set(60, 8), set(60, 8), set(60, 6)] })
    expect(routineFromWorkout(w)).toEqual([{ exerciseId: 'bench', sets: 3, reps: 8 }])
  })
})

describe('formatting sets', () => {
  it('formats by exercise kind and unit', () => {
    expect(formatSet({ weight: 60, reps: 8, durationSec: null }, 'weight', 'kg')).toBe('60 kg × 8')
    expect(formatSet({ weight: null, reps: 12, durationSec: null }, 'bodyweight', 'kg')).toBe('12 reps')
    expect(formatSet({ weight: 10, reps: 8, durationSec: null }, 'bodyweight', 'kg')).toBe('+10 kg × 8')
    expect(formatSet({ weight: null, reps: null, durationSec: 90 }, 'time', 'kg')).toBe('1:30')
    expect(formatSetShort({ weight: toKg(135, 'lb'), reps: 5, durationSec: null }, 'weight', 'lb')).toBe('135 × 5')
  })
})

describe('set types', () => {
  it('numbers working sets and letters warm-ups and drop sets', () => {
    expect(setLabels([{ warmup: true }, {}, { tag: 'failure' }, { tag: 'drop' }, {}])).toEqual(['W', '1', '2F', 'D', '3'])
  })

  it('clears the other flags when switching type', () => {
    expect(setTypePatch('drop')).toEqual({ warmup: undefined, tag: 'drop' })
    expect(setTypePatch('warmup')).toEqual({ warmup: true, tag: undefined })
    expect(setTypePatch('normal')).toEqual({ warmup: undefined, tag: undefined })
  })

  it('counts drop sets and sets to failure as working sets', () => {
    const w = workout('a', 0, { bench: [set(60, 8, { tag: 'failure' }), set(40, 10, { tag: 'drop' })] })
    expect(workoutStats(w).sets).toBe(2)
  })
})

describe('repMaxes', () => {
  it('gives the heaviest weight for at least N reps, merging ranges held by one set', () => {
    const a = workout('a', 1000, { bench: [set(60, 8), set(100, 1), set(40, 12, { warmup: true })] })
    const b = workout('b', 2000, { bench: [set(70, 5)] })
    const rm = repMaxes([b, a], 'bench')
    expect(rm.map((r) => [r.from, r.to, r.weightKg, r.workoutId])).toEqual([
      [1, 1, 100, 'a'],
      [2, 5, 70, 'b'],
      [6, 8, 60, 'a'],
    ])
  })

  it('keeps the first date on a tie and skips unfinished workouts', () => {
    const a = workout('a', 1000, { bench: [set(60, 3)] })
    const b = workout('b', 2000, { bench: [set(60, 3)] })
    const live = workout('c', 3000, { bench: [set(200, 1)] }, false)
    expect(repMaxes([b, live, a], 'bench')).toEqual([{ from: 1, to: 3, weightKg: 60, workoutId: 'a', startedAt: 1000 }])
  })
})

describe('volumeRecords', () => {
  it('finds the biggest set and the biggest session', () => {
    const a = workout('a', 1000, { bench: [set(100, 5), set(100, 5)] })
    const b = workout('b', 2000, { bench: [set(60, 10), set(20, 1)] })
    const r = volumeRecords([a, b], 'bench')
    expect(r.set).toMatchObject({ kg: 600, workoutId: 'b' })
    expect(r.session).toMatchObject({ kg: 1000, workoutId: 'a' })
    expect(volumeRecords([], 'bench')).toEqual({ set: null, session: null })
  })
})

describe('1RM percentages', () => {
  it('turns Epley around and rounds to loadable steps', () => {
    expect(repsAtPercent(100)).toBe(1)
    expect(repsAtPercent(90)).toBe(3)
    expect(repsAtPercent(80)).toBe(8)
    expect(repsAtPercent(50)).toBe(30)
    expect(roundToStep(101.3, 2.5)).toBe(102.5)
    expect(roundToStep(-1, 2.5)).toBe(0)
  })
})
