import { useId, useState, type ReactNode } from 'react'
import { FaChevronDown } from 'react-icons/fa'

export function Accordion({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="animated-accordion">
      <h3>
        <button
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {title}
          <FaChevronDown aria-hidden="true" />
        </button>
      </h3>
      <div
        id={id}
        className={`accordion-panel${open ? ' is-open' : ''}`}
        inert={!open}
      >
        <div>{children}</div>
      </div>
    </div>
  )
}
