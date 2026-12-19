import type { RefObject } from 'react'
import type { Source } from '../intelligence-api'

export function ReviewedTextEditor({
  source,
  disabled,
  editorRef,
}: {
  source: Source
  disabled: boolean
  editorRef: RefObject<HTMLDivElement | null>
}) {
  const texts = source.segments.map(
    (segment) => segment.correctedText ?? segment.originalText,
  )
  // Extraction can leave page breaks and empty segments after the last words.
  // Keep every source ID, but don't turn that trailing whitespace into scroll space.
  for (let index = texts.length - 1; index >= 0; index--) {
    texts[index] = texts[index].trimEnd()
    if (texts[index]) break
  }
  return (
    <div className="reviewed-text-field">
      <p>Reviewed text</p>
      <div
        ref={editorRef}
        role="textbox"
        aria-label="Reviewed text"
        aria-multiline="true"
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        className="reviewed-text-editor"
        spellCheck
        onDrop={(event) => event.preventDefault()}
        onPaste={(event) => {
          event.preventDefault()
          const selection = window.getSelection()
          if (!selection?.rangeCount) return
          const range = selection.getRangeAt(0)
          if (!event.currentTarget.contains(range.commonAncestorContainer))
            return
          range.deleteContents()
          const text = document.createTextNode(
            event.clipboardData.getData('text/plain'),
          )
          range.insertNode(text)
          range.setStartAfter(text)
          range.collapse(true)
          selection.removeAllRanges()
          selection.addRange(range)
        }}
      >
        {source.segments.map((segment, index) => (
          <div key={segment.id} data-source-segment={segment.id}>
            {texts[index]}
          </div>
        ))}
      </div>
    </div>
  )
}
