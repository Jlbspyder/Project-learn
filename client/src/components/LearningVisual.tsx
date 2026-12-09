import type { Visual } from '../../../server/intelligence/tutor-contracts'
import { useId } from 'react'

// Original Learn illustrations, drawn in code. No Duolingo assets or external URLs.
export function LearningVisual({
  visual,
  context = '',
}: {
  visual: Visual
  context?: string
}) {
  const clipId = useId().replace(/:/g, '')
  if (visual.type === 'objects')
    return (
      <div
        className="learning-object-group"
        role="img"
        aria-label={`${visual.count} ${visual.assetId} objects, ${visual.highlighted} highlighted`}
      >
        {Array.from({ length: visual.count }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={
              index < visual.highlighted ? 'object-highlighted' : 'object-muted'
            }
          >
            <LearningVisual
              visual={{
                type: 'illustration',
                assetId: visual.assetId,
                alt: visual.assetId,
              }}
            />
          </span>
        ))}
      </div>
    )
  if (visual.type === 'fraction') {
    const { numerator, denominator, shape } = visual
    // Older saved replies used circles even when their explanation named pizza.
    const object =
      shape === 'pizza' || shape === 'orange'
        ? shape
        : shape === 'circle'
          ? /\boranges?\b/i.test(context)
            ? 'orange'
            : /\bpizza\b/i.test(context)
              ? 'pizza'
              : null
          : null
    if (object)
      return (
        <svg
          className="learning-visual"
          viewBox="0 0 200 180"
          role="img"
          aria-label={`${numerator} of ${denominator} equal ${object} slices highlighted`}
        >
          <ellipse cx="100" cy="168" rx="68" ry="6" fill="#eaded2" />
          {Array.from({ length: denominator }, (_, i) => {
            const a = (i * Math.PI * 2) / denominator - Math.PI / 2
            const b = ((i + 1) * Math.PI * 2) / denominator - Math.PI / 2
            const path =
              denominator === 1
                ? undefined
                : `M100 88 L${100 + 74 * Math.cos(a)} ${88 + 74 * Math.sin(a)} A74 74 0 ${b - a > Math.PI ? 1 : 0} 1 ${100 + 74 * Math.cos(b)} ${88 + 74 * Math.sin(b)} Z`
            const sliceId = `${clipId}-${i}`
            return (
              <g
                key={i}
                data-pizza-slice={object === 'pizza' ? true : undefined}
                data-fruit-slice={object === 'orange' ? true : undefined}
                data-highlighted={i < numerator}
                opacity={i < numerator ? 1 : 0.3}
              >
                <defs>
                  <clipPath id={sliceId}>
                    {path ? (
                      <path d={path} />
                    ) : (
                      <circle cx="100" cy="88" r="74" />
                    )}
                  </clipPath>
                </defs>
                <g clipPath={`url(#${sliceId})`}>
                  {object === 'orange' ? (
                    <>
                      <circle cx="100" cy="88" r="74" fill="#ed922a" />
                      <circle cx="100" cy="88" r="68" fill="#fff1c7" />
                      <circle cx="100" cy="88" r="62" fill="#ffb443" />
                      {Array.from({ length: 12 }, (_, segment) => (
                        <path
                          key={segment}
                          transform={`rotate(${segment * 30} 100 88)`}
                          d="M100 88 V26"
                          stroke="#ffe4a2"
                          strokeWidth="2"
                        />
                      ))}
                      <circle cx="100" cy="88" r="7" fill="#fff1c7" />
                    </>
                  ) : (
                    <>
                      <circle cx="100" cy="88" r="74" fill="#cf813e" />
                      <circle cx="100" cy="88" r="65" fill="#db6540" />
                      <circle cx="100" cy="88" r="60" fill="#ffd36b" />
                      {[
                        [76, 48],
                        [124, 49],
                        [61, 91],
                        [137, 92],
                        [84, 124],
                        [118, 124],
                        [100, 78],
                      ].map(([x, y]) => (
                        <g key={`${x}-${y}`}>
                          <circle cx={x} cy={y} r="8" fill="#c6493d" />
                          <circle cx={x - 2} cy={y - 2} r="2" fill="#f28d64" />
                        </g>
                      ))}
                      <path
                        d="M89 35 l7 5 M145 69 l-6 6 M56 121 l7 -4 M108 138 l6 -5"
                        stroke="#438353"
                        strokeWidth="4"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                </g>
                {path && (
                  <path d={path} fill="none" stroke="#91552d" strokeWidth="2" />
                )}
              </g>
            )
          })}
        </svg>
      )
    const description = `${numerator} of ${denominator} equal parts shaded`
    return (
      <svg
        className="learning-visual"
        viewBox="0 0 200 180"
        role="img"
        aria-label={description}
      >
        {shape === 'bar' ? (
          Array.from({ length: denominator }, (_, i) => (
            <rect
              key={i}
              x={10 + (i * 180) / denominator}
              y="55"
              width={180 / denominator}
              height="70"
              fill={i < numerator ? '#d4417b' : '#fff5df'}
              stroke="#63354a"
              strokeWidth="2"
            />
          ))
        ) : denominator === 1 ? (
          <circle
            cx="100"
            cy="90"
            r="72"
            fill={numerator ? '#d4417b' : '#fff5df'}
            stroke="#63354a"
            strokeWidth="2"
          />
        ) : (
          Array.from({ length: denominator }, (_, i) => {
            const a = (i * Math.PI * 2) / denominator - Math.PI / 2
            const b = ((i + 1) * Math.PI * 2) / denominator - Math.PI / 2
            return (
              <path
                key={i}
                d={`M100 90 L${100 + 72 * Math.cos(a)} ${90 + 72 * Math.sin(a)} A72 72 0 ${b - a > Math.PI ? 1 : 0} 1 ${100 + 72 * Math.cos(b)} ${90 + 72 * Math.sin(b)} Z`}
                fill={i < numerator ? '#d4417b' : '#fff5df'}
                stroke="#63354a"
                strokeWidth="2"
              />
            )
          })
        )}
      </svg>
    )
  }
  if (
    !['cat', 'dog', 'tree', 'sun', 'book', 'apple', 'orange'].includes(
      visual.assetId,
    )
  )
    return (
      <img
        className="learning-visual"
        src={`/api/assets/${visual.assetId}/content?view=1`}
        alt={visual.alt}
      />
    )
  return (
    <svg
      className="learning-visual"
      viewBox="0 0 200 180"
      role="img"
      aria-label={visual.alt}
    >
      <ellipse cx="100" cy="163" rx="65" ry="8" fill="#eddfd9" />
      {visual.assetId === 'orange' && (
        <>
          <circle cx="100" cy="96" r="62" fill="#f39a28" />
          <path
            d="M63 58 Q39 80 51 111"
            stroke="#ffd17a"
            strokeWidth="10"
            fill="none"
            strokeLinecap="round"
          />
          <path
            d="M98 37 Q99 19 108 14"
            stroke="#805333"
            strokeWidth="5"
            fill="none"
          />
          <path d="M104 30 Q119 7 144 22 Q133 43 104 30" fill="#4c9c60" />
          <circle cx="130" cy="127" r="3" fill="#dc7f17" />
          <circle cx="143" cy="107" r="3" fill="#dc7f17" />
        </>
      )}
      {visual.assetId === 'cat' && (
        <>
          <path
            d="M40 80 L35 22 L76 49 Q100 36 124 49 L166 22 L159 88"
            fill="#b589e6"
            stroke="#613b83"
            strokeWidth="3"
          />
          <ellipse cx="100" cy="103" rx="64" ry="56" fill="#c5a0ef" />
          <ellipse cx="77" cy="96" rx="6" ry="10" fill="#382638" />
          <ellipse cx="123" cy="96" rx="6" ry="10" fill="#382638" />
          <ellipse cx="100" cy="124" rx="26" ry="20" fill="#fff5e8" />
          <path d="M91 114 L109 114 L100 124 Z" fill="#d4417b" />
          <path
            d="M50 116 H25 M50 126 L23 132 M150 116 H175 M150 126 L177 132"
            stroke="#613b83"
            strokeWidth="3"
          />
        </>
      )}
      {visual.assetId === 'dog' && (
        <>
          <path
            d="M55 48 Q15 29 24 111 Q40 142 62 98 M145 48 Q185 29 176 111 Q160 142 138 98"
            fill="#94613c"
          />
          <rect x="45" y="40" width="110" height="115" rx="5" fill="#d89d60" />
          <circle cx="77" cy="88" r="6" fill="#382638" />
          <circle cx="123" cy="88" r="6" fill="#382638" />
          <ellipse cx="100" cy="117" rx="32" ry="23" fill="#fff5e8" />
          <ellipse cx="100" cy="108" rx="12" ry="8" fill="#382638" />
          <path d="M91 124 V140 Q100 154 109 140 V124" fill="#ec8fb3" />
        </>
      )}
      {visual.assetId === 'tree' && (
        <>
          <path d="M89 95 H111 L119 159 H81Z" fill="#9c653e" />
          <circle cx="64" cy="77" r="38" fill="#41935b" />
          <circle cx="136" cy="77" r="38" fill="#41935b" />
          <circle cx="100" cy="48" r="40" fill="#5caf69" />
          <circle cx="100" cy="87" r="40" fill="#5caf69" />
        </>
      )}
      {visual.assetId === 'sun' && (
        <>
          <g stroke="#e9a218" strokeWidth="7">
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                transform={`rotate(${i * 30} 100 85)`}
                d="M100 15 V3"
              />
            ))}
          </g>
          <circle cx="100" cy="85" r="50" fill="#f7c845" />
          <circle cx="84" cy="78" r="4" />
          <circle cx="116" cy="78" r="4" />
          <path
            d="M84 98 Q100 114 116 98"
            fill="none"
            stroke="#704d20"
            strokeWidth="3"
          />
        </>
      )}
      {visual.assetId === 'book' && (
        <>
          <path
            d="M22 43 Q62 28 100 48 Q138 28 178 43 V143 Q138 128 100 148 Q62 128 22 143Z"
            fill="#fff5df"
            stroke="#386f8d"
            strokeWidth="7"
          />
          <path d="M100 48 V148" stroke="#386f8d" strokeWidth="3" />
          <path
            d="M40 65 H78 M40 84 H78 M40 103 H78 M122 65 H160 M122 84 H160 M122 103 H160"
            stroke="#bc9fb0"
            strokeWidth="3"
          />
        </>
      )}
      {visual.assetId === 'apple' && (
        <>
          <path
            d="M100 49 Q49 21 36 83 Q27 138 78 158 Q100 149 122 158 Q173 138 164 83 Q151 21 100 49"
            fill="#df5170"
          />
          <path
            d="M99 48 Q90 28 101 14"
            stroke="#805333"
            strokeWidth="8"
            fill="none"
          />
          <path d="M104 37 Q112 8 146 18 Q140 44 104 37" fill="#4c9c60" />
          <path
            d="M59 69 Q44 90 53 109"
            stroke="#ffb7c4"
            strokeWidth="9"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}
    </svg>
  )
}
