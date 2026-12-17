import type { ExerciseKind, RoutineExercise, SetTag, Workout, WorkoutSet } from '../db/types'
import { formatClock } from './dates'
import { fmtNum, kgTo, type WeightUnit } from './units'

/** Estimated one-rep max (Epley formula). */
export function e1rm(weight: number, reps: number): number {
  if (!(weight > 0) || !(reps > 0)) return 0
  return reps === 1 ? weight : weight * (1 + reps / 30)
}

export const isWorking = (s: WorkoutSet) => s.done && !s.warmup

/** A set counts once it has reps (or a time, for timed exercises). */
export function hasData(s: WorkoutSet, kind: ExerciseKind): boolean {
  return kind === 'time' ? (s.durationSec ?? 0) > 0 : (s.reps ?? 0) > 0
}

export const setVolume = (s: WorkoutSet) => (s.weight ?? 0) * (s.reps ?? 0)

export function withExerciseIds(w: Workout): Workout {
  return { ...w, exerciseIds: [...new Set(w.exercises.map((e) => e.exerciseId))] }
}

export interface WorkoutStats {
  durationSec: number
  sets: number
  volumeKg: number
  exercises: number
}

/** Duration, completed working sets and volume (load × reps). Warm-ups are excluded. */
export function workoutStats(w: Workout, now = Date.now()): WorkoutStats {
  let sets = 0
  let volumeKg = 0
  for (const ex of w.exercises) {
    for (const s of ex.sets) {
      if (!isWorking(s)) continue
      sets++
      volumeKg += setVolume(s)
    }
  }
  return {
    durationSec: Math.max(0, ((w.finishedAt ?? now) - w.startedAt) / 1000),
    sets,
    volumeKg,
    exercises: w.exercises.length,
  }
}

export const countSets = (w: Workout) => w.exercises.reduce((n, e) => n + e.sets.length, 0)

/**
 * Prepare a workout for saving: keep every set with reps/time entered (ticked or not),
 * drop empty placeholder sets, and drop exercises left with no sets.
 */
export function cleanupForFinish(w: Workout, kindOf: (exerciseId: string) => ExerciseKind): Workout {
  const exercises = w.exercises
    .map((ex) => ({
      ...ex,
      sets: ex.sets.filter((s) => hasData(s, kindOf(ex.exerciseId))).map((s) => ({ ...s, done: true })),
    }))
    .filter((ex) => ex.sets.length > 0)
  return withExerciseIds({ ...w, exercises })
}

/** Sets logged for an exercise in the most recent finished workout that started before `before`. */
export function previousSets(
  exerciseId: string,
  workouts: Workout[],
  before: number,
  excludeId?: string,
): WorkoutSet[] | null {
  let best: Workout | undefined
  for (const w of workouts) {
    if (w.id === excludeId || w.finishedAt == null || w.startedAt >= before) continue
    if (!w.exercises.some((e) => e.exerciseId === exerciseId)) continue
    if (!best || w.startedAt > best.startedAt) best = w
  }
  if (!best) return null
  return best.exercises
    .filter((e) => e.exerciseId === exerciseId)
    .flatMap((e) => e.sets)
    .filter((s) => s.done)
}

/** Headline metric for one session: best e1RM, most reps, or longest time. */
export function sessionBest(sets: WorkoutSet[], kind: ExerciseKind): number {
  let best = 0
  for (const s of sets) {
    if (!isWorking(s)) continue
    const v =
      kind === 'weight' ? e1rm(s.weight ?? 0, s.reps ?? 0) : kind === 'bodyweight' ? (s.reps ?? 0) : (s.durationSec ?? 0)
    if (v > best) best = v
  }
  return best
}

export type PRKind = 'e1rm' | 'weight' | 'reps' | 'time'

export const PR_LABELS: Record<PRKind, string> = {
  e1rm: 'Best e1RM',
  weight: 'Heaviest',
  reps: 'Most reps',
  time: 'Longest',
}

/**
 * Records set in `workout` versus every earlier finished workout, keyed by set id.
 * An exercise's first-ever session sets no records (otherwise everything would be a PR).
 */
export function findPRs(
  workout: Workout,
  history: Workout[],
  kindOf: (exerciseId: string) => ExerciseKind,
): Map<string, PRKind[]> {
  const result = new Map<string, PRKind[]>()
  const earlier = history.filter(
    (h) => h.id !== workout.id && h.finishedAt != null && h.startedAt < workout.startedAt,
  )
  for (const exId of new Set(workout.exercises.map((e) => e.exerciseId))) {
    const kind = kindOf(exId)
    const past = earlier
      .flatMap((h) => h.exercises.filter((e) => e.exerciseId === exId).flatMap((e) => e.sets))
      .filter(isWorking)
    if (past.length === 0) continue
    const sets = workout.exercises
      .filter((e) => e.exerciseId === exId)
      .flatMap((e) => e.sets)
      .filter(isWorking)
    const metrics: Array<[PRKind, (s: WorkoutSet) => number]> =
      kind === 'weight'
        ? [
            ['e1rm', (s) => e1rm(s.weight ?? 0, s.reps ?? 0)],
            ['weight', (s) => ((s.reps ?? 0) > 0 ? (s.weight ?? 0) : 0)],
          ]
        : kind === 'bodyweight'
          ? [['reps', (s) => s.reps ?? 0]]
          : [['time', (s) => s.durationSec ?? 0]]
    for (const [prKind, metric] of metrics) {
      let top: WorkoutSet | undefined
      let topVal = past.reduce((m, s) => Math.max(m, metric(s)), 0)
      for (const s of sets) {
        const v = metric(s)
        if (v > topVal + 1e-9) {
          top = s
          topVal = v
        }
      }
      if (top) result.set(top.id, [...(result.get(top.id) ?? []), prKind])
    }
  }
  return result
}

/** "60 kg × 8", "12 reps", "+10 kg × 8", "1:30". */
export function formatSet(s: Pick<WorkoutSet, 'weight' | 'reps' | 'durationSec'>, kind: ExerciseKind, u: WeightUnit): string {
  const w = s.weight != null && s.weight > 0 ? fmtNum(kgTo(s.weight, u), 1) : null
  if (kind === 'time') {
    const t = formatClock(s.durationSec ?? 0)
    return w ? `${w} ${u} · ${t}` : t
  }
  const reps = s.reps ?? 0
  if (kind === 'bodyweight') return w ? `+${w} ${u} × ${reps}` : `${reps} reps`
  return w ? `${w} ${u} × ${reps}` : `${reps} reps`
}

/** Compact form for the "previous" column: "60 × 8", "12", "1:30". */
export function formatSetShort(s: Pick<WorkoutSet, 'weight' | 'reps' | 'durationSec'>, kind: ExerciseKind, u: WeightUnit): string {
  const w = s.weight != null && s.weight > 0 ? fmtNum(kgTo(s.weight, u), 1) : null
  if (kind === 'time') return formatClock(s.durationSec ?? 0)
  if (kind === 'bodyweight') return w ? `+${w} × ${s.reps ?? 0}` : `${s.reps ?? 0}`
  return w ? `${w} × ${s.reps ?? 0}` : `${s.reps ?? 0}`
}

/** The single most impressive set (highest e1RM / reps / time). */
export function bestSet(sets: WorkoutSet[], kind: ExerciseKind): WorkoutSet | null {
  let best: WorkoutSet | null = null
  let bestVal = 0
  for (const s of sets) {
    if (!isWorking(s)) continue
    const v = sessionBest([s], kind)
    if (v > bestVal) {
      best = s
      bestVal = v
    }
  }
  return best
}

/** Turn a finished workout into routine rows: working-set count and most common rep target. */
export function routineFromWorkout(w: Workout): Omit<RoutineExercise, 'id'>[] {
  return w.exercises.map((ex) => {
    const working = ex.sets.filter((s) => !s.warmup)
    const freq = new Map<number, number>()
    for (const s of working) if (s.reps) freq.set(s.reps, (freq.get(s.reps) ?? 0) + 1)
    let reps: number | null = null
    let top = 0
    for (const [r, n] of freq) if (n > top) [reps, top] = [r, n]
    return { exerciseId: ex.exerciseId, sets: Math.max(1, working.length), reps }
  })
}

/* ───────── Set types ───────── */

export type SetType = 'normal' | 'warmup' | SetTag

export function setType(s: Pick<WorkoutSet, 'warmup' | 'tag'>): SetType {
  return s.warmup ? 'warmup' : (s.tag ?? 'normal')
}

/** The fields to save for a set type (clears the others). */
export function setTypePatch(t: SetType): Pick<WorkoutSet, 'warmup' | 'tag'> {
  return { warmup: t === 'warmup' ? true : undefined, tag: t === 'drop' || t === 'failure' ? t : undefined }
}

export const SET_TYPE_LABELS: Record<SetType, string> = {
  normal: 'Normal set',
  warmup: 'Warm-up',
  drop: 'Drop set',
  failure: 'To failure',
}

/**
 * What the "Set" column shows: working sets are numbered 1, 2, 3; a set to failure keeps its number
 * with an F ("3F"); warm-ups show W and drop sets D, since both hang off a working set.
 */
export function setLabels(sets: Pick<WorkoutSet, 'warmup' | 'tag'>[]): string[] {
  let n = 0
  return sets.map((s) => {
    const t = setType(s)
    if (t === 'warmup') return 'W'
    if (t === 'drop') return 'D'
    n++
    return t === 'failure' ? `${n}F` : String(n)
  })
}

/* ───────── Records ───────── */

export interface RepMax {
  /** rep range the record covers, e.g. 2–8 */
  from: number
  to: number
  weightKg: number
  workoutId: string
  startedAt: number
}

/**
 * Heaviest weight lifted for at least N reps, for every N up to the most reps done with weight.
 * 100 × 1 and 60 × 8 give 1 rep: 100, 2–8 reps: 60. Neighbouring counts held by the same set are
 * merged into one range. The earliest set wins a tie, so a record keeps the date it was first set.
 */
export function repMaxes(workouts: Workout[], exerciseId: string, maxReps = 20): RepMax[] {
  const sorted = workouts.filter((w) => w.finishedAt != null).sort((a, b) => a.startedAt - b.startedAt)
  const best: (RepMax & { setId: string })[] = []
  for (const w of sorted) {
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue
      for (const s of we.sets) {
        const kg = s.weight ?? 0
        const reps = Math.min(maxReps, s.reps ?? 0)
        if (!isWorking(s) || kg <= 0 || reps <= 0) continue
        for (let r = 1; r <= reps; r++) {
          if (!best[r] || kg > best[r].weightKg + 1e-9) {
            best[r] = { from: r, to: r, weightKg: kg, workoutId: w.id, startedAt: w.startedAt, setId: s.id }
          }
        }
      }
    }
  }
  const out: (RepMax & { setId: string })[] = []
  for (const b of best) {
    if (!b) continue
    const last = out[out.length - 1]
    if (last && last.setId === b.setId && last.to === b.from - 1) last.to = b.from
    else out.push({ ...b })
  }
  return out.map(({ from, to, weightKg, workoutId, startedAt }) => ({ from, to, weightKg, workoutId, startedAt }))
}

export interface VolumeRecord {
  kg: number
  workoutId: string
  startedAt: number
}

const beats = (v: number, at: number, rec: VolumeRecord | null) =>
  v > 0 && (!rec || v > rec.kg + 1e-9 || (Math.abs(v - rec.kg) <= 1e-9 && at < rec.startedAt))

/** Most load × reps in one working set, and in one session, for an exercise. */
export function volumeRecords(
  workouts: Workout[],
  exerciseId: string,
): { set: VolumeRecord | null; session: VolumeRecord | null } {
  let set: VolumeRecord | null = null
  let session: VolumeRecord | null = null
  for (const w of workouts) {
    if (w.finishedAt == null) continue
    let total = 0
    for (const we of w.exercises) {
      if (we.exerciseId !== exerciseId) continue
      for (const s of we.sets) {
        if (!isWorking(s)) continue
        const v = setVolume(s)
        total += v
        if (beats(v, w.startedAt, set)) set = { kg: v, workoutId: w.id, startedAt: w.startedAt }
      }
    }
    if (beats(total, w.startedAt, session)) session = { kg: total, workoutId: w.id, startedAt: w.startedAt }
  }
  return { set, session }
}

export const ONE_RM_PERCENTS = [100, 95, 90, 85, 80, 75, 70, 65, 60, 50] as const

/** Reps you could do at a share of your 1RM: the Epley formula turned around. */
export function repsAtPercent(pct: number): number {
  if (pct >= 100) return 1
  return Math.max(1, Math.round(30 * (100 / pct - 1)))
}

/** Round a load to what you can put on the bar (2.5 kg / 5 lb steps), never below zero. */
export function roundToStep(v: number, step: number): number {
  return Math.max(0, Math.round(v / step) * step)
}
