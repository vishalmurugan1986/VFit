import { useState } from 'react'
import { Button, Segmented, Sheet } from '../../components/ui'
import { BARS, loadedTotal, PLATES, platesPerSide } from '../../lib/plates'
import { fmtNum, kgTo, toKg, type WeightUnit } from '../../lib/units'

/**
 * Plate calculator: shows how to load a weight on the bar, and builds a weight from plates.
 * Opens on the set's weight (or last time's); "Use" writes the loaded total back to the set.
 */
export function PlateSheet({
  open,
  onClose,
  unit,
  initialKg,
  onUse,
}: {
  open: boolean
  onClose: () => void
  unit: WeightUnit
  initialKg: number | null
  onUse: (kg: number) => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Plate calculator">
      <PlateCalculator
        unit={unit}
        initialKg={initialKg}
        onUse={(kg) => {
          onUse(kg)
          onClose()
        }}
      />
    </Sheet>
  )
}

const barKey = (u: WeightUnit) => `fitness.plateBar.${u}`

function savedBar(u: WeightUnit): number {
  try {
    const v = Number(localStorage.getItem(barKey(u)))
    return BARS[u].includes(v) && localStorage.getItem(barKey(u)) !== null ? v : BARS[u][0]
  } catch {
    return BARS[u][0]
  }
}

const desc = (list: number[]) => [...list].sort((a, b) => b - a)

/** Mounted only while the sheet is open, so it starts fresh from the set each time. */
function PlateCalculator({
  unit,
  initialKg,
  onUse,
}: {
  unit: WeightUnit
  initialKg: number | null
  onUse: (kg: number) => void
}) {
  const plates = PLATES[unit]
  const target = initialKg != null && initialKg > 0 ? kgTo(initialKg, unit) : null
  const [bar, setBarState] = useState(() => savedBar(unit))
  // Until you add or remove a plate, the plates follow the weight you opened with (and the bar).
  const [manual, setManual] = useState<number[] | null>(null)
  const solved = target ? platesPerSide(target, bar, plates) : { plates: [], left: 0 }
  const side = manual ?? solved.plates
  const left = manual ? 0 : solved.left

  const setBar = (b: number) => {
    setBarState(b)
    try {
      localStorage.setItem(barKey(unit), String(b))
    } catch {
      /* fine: the bar just isn't remembered */
    }
  }
  const add = (p: number) => setManual(desc([...side, p]))
  const removeAt = (i: number) => setManual(side.filter((_, j) => j !== i))

  const total = loadedTotal(bar, side)
  const perSide = total - bar === 0 ? 0 : (total - bar) / 2
  const max = plates[0]

  return (
    <div className="flex flex-col">
      <div className="text-center">
        <p className="font-rounded text-largetitle font-bold tabular-nums">
          {fmtNum(total, 2)}
          <span className="ml-1 text-title3 font-semibold text-ink-2">{unit}</span>
        </p>
        <p className="text-footnote text-ink-2 tabular-nums">
          {bar > 0 ? `Bar ${fmtNum(bar, 2)} ${unit}` : 'No bar'}
          {perSide > 0 && ` + ${fmtNum(perSide, 2)} ${unit} each side`}
        </p>
        {left > 0 && (
          <p className="mt-1 text-footnote text-bad-ink" role="status">
            {fmtNum(target ?? 0, 2)} {unit} can’t be made with these plates; this is the closest below it.
          </p>
        )}
      </div>

      {/* One side of the bar, plates heaviest first from the collar. Tap a plate to take the pair off. */}
      <div className="mt-4 flex h-28 items-center rounded-xl bg-fill px-3" aria-label="Plates on one side">
        <div aria-hidden className="h-3 w-8 shrink-0 rounded-l-sm bg-muted" />
        <div aria-hidden className="h-9 w-2 shrink-0 rounded-sm bg-ink-2" />
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto py-1">
          {side.length === 0 ? (
            <span className="pl-3 text-footnote text-ink-2">{bar > 0 ? 'Empty bar' : 'No plates'}</span>
          ) : (
            side.map((p, i) => (
              <button
                key={`${i}-${p}`}
                type="button"
                onClick={() => removeAt(i)}
                aria-label={`Remove a pair of ${fmtNum(p, 2)} ${unit} plates`}
                className="grid w-8 shrink-0 place-items-center rounded-md bg-accent text-caption2 font-bold text-on-accent tabular-nums transition-transform active:scale-95"
                style={{ height: `${Math.round(36 + (60 * p) / max)}px` }}
              >
                {fmtNum(p, 2)}
              </button>
            ))
          )}
          <div aria-hidden className="h-3 min-w-4 flex-1 rounded-r-sm bg-muted" />
        </div>
      </div>

      <h3 className="mt-6 mb-2 text-footnote text-ink-2 uppercase">Add a pair</h3>
      <div className="grid grid-cols-4 gap-2">
        {plates.map((p) => (
          <Button key={p} variant="secondary" onClick={() => add(p)} aria-label={`Add a pair of ${fmtNum(p, 2)} ${unit} plates`}>
            +{fmtNum(p, 2)}
          </Button>
        ))}
        <Button variant="ghost" disabled={side.length === 0} onClick={() => setManual([])}>
          Clear
        </Button>
      </div>

      <h3 className="mt-6 mb-2 text-footnote text-ink-2 uppercase">Bar</h3>
      <Segmented
        full
        ariaLabel="Bar weight"
        value={bar}
        onChange={setBar}
        options={BARS[unit].map((b) => ({ value: b, label: b === 0 ? 'None' : `${fmtNum(b)} ${unit}` }))}
      />

      <Button className="mt-6" variant="primary" size="lg" full disabled={total <= 0} onClick={() => onUse(toKg(total, unit))}>
        Use {fmtNum(total, 2)} {unit}
      </Button>
    </div>
  )
}
