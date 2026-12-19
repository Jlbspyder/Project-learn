import { useRef, useState } from 'react'
import type { PublicActivity } from '../../../server/intelligence/tutor-contracts'
import type { ActivityAnswer } from '../../../server/intelligence/activity-grading'
import { LearningVisual } from './LearningVisual'
import { activityDefaults } from '../activity-state'

type Interactive = Exclude<PublicActivity, { choices: unknown }>
function Diagram({ kind }: { kind: 'plant' | 'water-cycle' | 'parts' }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className="diagram-backdrop"
      role="img"
      aria-label={`${kind.replace('-', ' ')} diagram`}
    >
      <rect width="100" height="100" rx="8" fill="#fff5e9" />
      {kind === 'plant' ? (
        <>
          <path
            d="M50 85V25M50 60Q18 30 25 55Q30 70 50 60M50 45Q80 20 77 48Q65 58 50 45"
            fill="#6eac79"
            stroke="#47694b"
            strokeWidth="2"
          />
          <circle cx="50" cy="23" r="10" fill="#e994b5" />
          <circle cx="50" cy="23" r="4" fill="#e9c96a" />
          <path
            d="M50 85L35 96M50 85L62 96M50 85V98"
            stroke="#8c6651"
            strokeWidth="2"
          />
          <path d="M10 84H90" stroke="#bca48b" />
        </>
      ) : kind === 'water-cycle' ? (
        <>
          <path d="M5 80Q20 70 35 80T65 80T95 80V98H5Z" fill="#93c9dd" />
          <path
            d="M25 62V35L20 43M25 35L30 43M65 35V62L60 54M65 62L70 54"
            fill="none"
            stroke="#698aa6"
            strokeWidth="3"
          />
          <ellipse cx="55" cy="20" rx="25" ry="10" fill="#c8d9e0" />
          <circle cx="15" cy="15" r="9" fill="#efcd69" />
        </>
      ) : (
        <>
          <rect x="12" y="12" width="32" height="32" fill="#e994b5" />
          <circle cx="70" cy="30" r="17" fill="#93c9dd" />
          <path d="M20 85L50 52L80 85Z" fill="#a4c6a0" />
        </>
      )}
    </svg>
  )
}
export function InteractiveActivity({
  activity,
  value,
  disabled,
  onChange,
}: {
  activity: Interactive
  value: ActivityAnswer
  disabled: boolean
  onChange: (value: ActivityAnswer) => void
}) {
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState<ActivityAnswer['strokes']>([])
  const drawing = useRef(false)
  const currentStroke = useRef<{ x: number; y: number }[]>([])
  const answer = activityDefaults(activity, value)
  if ('targets' in activity) {
    const place = (targetId: string, itemId = selected) => {
      if (!itemId) return
      onChange({
        placements: [
          ...(answer.placements ?? []).filter((p) => p.itemId !== itemId),
          { itemId, targetId },
        ],
      })
      setSelected('')
    }
    return (
      <div className="interactive-activity">
        <p>
          Select an item, then a target, or use the dropdowns. Dragging also
          works.
        </p>
        <div className="activity-items">
          {activity.items.map((item) => (
            <button
              type="button"
              key={item.id}
              draggable={!disabled}
              disabled={disabled}
              aria-pressed={selected === item.id}
              onClick={() => setSelected(item.id)}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', item.id)
                setSelected(item.id)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {activity.type === 'LABEL' && (
          <div className="activity-diagram" aria-label="Diagram label targets">
            <Diagram kind={activity.diagram} />
            <svg
              className="diagram-overlay"
              viewBox="0 0 100 100"
              role="img"
              aria-label="Numbered diagram positions"
            >
              {activity.targets.map((target, index) => (
                <g key={target.id}>
                  <circle cx={target.x} cy={target.y} r="7" fill="#f4bad0" />
                  <text
                    x={target.x}
                    y={target.y + 2}
                    textAnchor="middle"
                    fontSize="6"
                  >
                    {index + 1}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}
        <div className="activity-targets">
          {activity.targets.map((target, index) => (
            <button
              type="button"
              key={target.id}
              disabled={disabled || !selected}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const itemId = e.dataTransfer.getData('text/plain')
                if (activity.items.some((i) => i.id === itemId))
                  place(target.id, itemId)
              }}
              onClick={() => place(target.id)}
            >
              {activity.type === 'LABEL' ? `${index + 1}. ` : ''}
              {target.label}
            </button>
          ))}
        </div>
        {activity.items.map((item) => (
          <label key={item.id}>
            {item.label}
            <select
              disabled={disabled}
              aria-label={`Place ${item.label}`}
              value={
                answer.placements?.find((p) => p.itemId === item.id)
                  ?.targetId ?? ''
              }
              onChange={(e) => place(e.target.value, item.id)}
            >
              <option value="" disabled>
                Choose a target
              </option>
              {activity.targets.map((target, index) => (
                <option key={target.id} value={target.id}>
                  {activity.type === 'LABEL' ? `${index + 1}. ` : ''}
                  {target.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    )
  }
  if (activity.type === 'ORDER') {
    const order = answer.order!
    const move = (index: number, delta: number) => {
      const next = [...order]
      ;[next[index], next[index + delta]] = [next[index + delta], next[index]]
      onChange({ order: next })
    }
    return (
      <ol className="interactive-activity activity-order">
        {order.map((id, index) => (
          <li key={id}>
            <span>{activity.items.find((i) => i.id === id)?.label}</span>
            <button
              type="button"
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
              aria-label={`Move item ${index + 1} up`}
            >
              ↑
            </button>
            <button
              type="button"
              disabled={disabled || index === order.length - 1}
              onClick={() => move(index, 1)}
              aria-label={`Move item ${index + 1} down`}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
    )
  }
  if (activity.type === 'BLANK')
    return (
      <div className="interactive-activity">
        {activity.items.map((item) => (
          <label key={item.id}>
            {item.label}
            <input
              disabled={disabled}
              maxLength={100}
              value={answer.blanks?.find((b) => b.id === item.id)?.value ?? ''}
              onChange={(e) =>
                onChange({
                  blanks: [
                    ...(answer.blanks ?? []).filter((b) => b.id !== item.id),
                    { id: item.id, value: e.target.value },
                  ],
                })
              }
            />
          </label>
        ))}
      </div>
    )
  if (activity.type === 'FRACTION_BUILD')
    return (
      <div className="interactive-activity">
        <LearningVisual
          visual={{
            type: 'fraction',
            shape: activity.shape,
            numerator: answer.numerator!,
            denominator: activity.denominator,
          }}
          context="Equal parts"
        />
        <label>
          Shaded parts: {answer.numerator} of {activity.denominator}
          <input
            aria-label="Shaded parts"
            type="range"
            min="0"
            max={activity.denominator}
            value={answer.numerator}
            disabled={disabled}
            onChange={(e) => onChange({ numerator: Number(e.target.value) })}
          />
        </label>
        <div className="activity-items">
          {Array.from({ length: activity.denominator }, (_, index) => (
            <button
              type="button"
              key={index}
              aria-label={`Shade ${index + 1} parts`}
              aria-pressed={index < answer.numerator!}
              disabled={disabled}
              onClick={() => onChange({ numerator: index + 1 })}
            >
              {index + 1}
            </button>
          ))}
        </div>
      </div>
    )
  if (activity.type === 'COUNT_GROUP')
    return (
      <div className="interactive-activity">
        <p>Make groups of {activity.groupSize}.</p>
        <div className="counting-groups">
          {Array.from(
            { length: Math.ceil(activity.count / activity.groupSize) },
            (_, group) => (
              <div className="counting-group" key={group}>
                {Array.from(
                  {
                    length: Math.min(
                      activity.groupSize,
                      activity.count - group * activity.groupSize,
                    ),
                  },
                  (_, index) => (
                    <LearningVisual
                      key={index}
                      visual={{
                        type: 'illustration',
                        assetId: activity.assetId,
                        alt: activity.assetId,
                      }}
                      context="Counting objects"
                    />
                  ),
                )}
              </div>
            ),
          )}
        </div>
        <label>
          How many groups?
          <input
            type="number"
            min="0"
            max="20"
            aria-label="Number of groups"
            disabled={disabled}
            value={answer.count}
            onChange={(e) =>
              onChange({
                count: Math.min(20, Math.max(0, Number(e.target.value))),
              })
            }
          />
        </label>
      </div>
    )
  if (activity.type === 'REGION')
    return (
      <div className="interactive-activity">
        <p>Explore every region. This is ungraded practice.</p>
        <div className="activity-diagram region-diagram">
          <Diagram kind={activity.diagram} />
          {activity.regions.map((region) => (
            <button
              type="button"
              key={region.id}
              disabled={disabled}
              style={{ left: `${region.x}%`, top: `${region.y}%` }}
              aria-pressed={answer.visited?.includes(region.id) ?? false}
              onClick={() => {
                setSelected(region.id)
                onChange({
                  visited: [...new Set([...(answer.visited ?? []), region.id])],
                })
              }}
            >
              {region.label}
            </button>
          ))}
        </div>
        {activity.regions
          .filter((r) => r.id === selected || answer.visited?.includes(r.id))
          .map((r) => (
            <p key={r.id}>
              <strong>{r.label}: </strong>
              {r.explanation}
            </p>
          ))}
      </div>
    )
  if (activity.type === 'DRAW') {
    const strokes = draft?.length
      ? [...(answer.strokes ?? []), ...draft]
      : (answer.strokes ?? [])
    return (
      <div className="interactive-activity">
        <p>{activity.prompt}</p>
        <p>
          Explore with a drawing. Your drawing is saved, but is not
          automatically graded.
        </p>
        <svg
          className="drawing-canvas"
          viewBox="0 0 100 100"
          role="img"
          aria-label="Drawing canvas"
          tabIndex={0}
          onPointerDown={(e) => {
            if (disabled || (answer.strokes?.length ?? 0) >= 40) return
            const box = e.currentTarget.getBoundingClientRect()
            const point = {
              x: Math.max(
                0,
                Math.min(100, ((e.clientX - box.left) / box.width) * 100),
              ),
              y: Math.max(
                0,
                Math.min(100, ((e.clientY - box.top) / box.height) * 100),
              ),
            }
            drawing.current = true
            currentStroke.current = [point]
            setDraft([[point]])
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (
              !drawing.current ||
              disabled ||
              currentStroke.current.length >= 150
            )
              return
            const box = e.currentTarget.getBoundingClientRect()
            currentStroke.current.push({
              x: Math.max(
                0,
                Math.min(100, ((e.clientX - box.left) / box.width) * 100),
              ),
              y: Math.max(
                0,
                Math.min(100, ((e.clientY - box.top) / box.height) * 100),
              ),
            })
            setDraft([[...currentStroke.current]])
          }}
          onPointerUp={() => {
            if (!drawing.current) return
            drawing.current = false
            onChange({
              strokes: [...(answer.strokes ?? []), currentStroke.current],
            })
            setDraft([])
          }}
          onPointerCancel={() => {
            drawing.current = false
            setDraft([])
          }}
        >
          <rect width="100" height="100" fill="#fffaf2" />
          {strokes.map((stroke, index) => (
            <polyline
              key={index}
              points={stroke.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="#ab3563"
              strokeWidth="1"
              strokeLinecap="round"
            />
          ))}
        </svg>
        <p>Keyboard alternative: add a shape, then undo or clear.</p>
        <div className="activity-items">
          <button
            type="button"
            disabled={disabled || (answer.strokes?.length ?? 0) >= 40}
            onClick={() =>
              onChange({
                strokes: [
                  ...(answer.strokes ?? []),
                  [
                    { x: 25, y: 25 },
                    { x: 75, y: 25 },
                    { x: 75, y: 75 },
                    { x: 25, y: 75 },
                    { x: 25, y: 25 },
                  ],
                ],
              })
            }
          >
            Add square
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onChange({ strokes: (answer.strokes ?? []).slice(0, -1) })
            }
          >
            Undo stroke
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange({ strokes: [] })}
          >
            Clear drawing
          </button>
        </div>
      </div>
    )
  }
  return null
}
