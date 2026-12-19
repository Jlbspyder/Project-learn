// Keep source IDs behind a single document editor, including when paragraphs are
// split, joined or removed. Original page/time metadata stays on the source.
export function reviewedSegments(editor: HTMLElement, ids: string[]) {
  const text = new Map(ids.map((id) => [id, '']))
  let current = ids[0]
  const append = (value: string) => {
    if (current) text.set(current, text.get(current)! + value)
  }
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      append(node.textContent ?? '')
      return
    }
    if (!(node instanceof HTMLElement)) return
    const id = node.dataset.sourceSegment
    if (id && text.has(id)) current = id
    if (node.tagName === 'BR') {
      append('\n')
      return
    }
    if (
      ['DIV', 'P'].includes(node.tagName) &&
      text.get(current) &&
      !text.get(current)!.endsWith('\n')
    )
      append('\n')
    node.childNodes.forEach(visit)
  }
  editor.childNodes.forEach(visit)
  return ids.map((id) => ({ id, text: text.get(id)! }))
}
