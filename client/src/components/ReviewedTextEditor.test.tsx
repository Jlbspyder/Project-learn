// @vitest-environment jsdom
import { createRef } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { ReviewedTextEditor } from './ReviewedTextEditor'
import { reviewedSegments } from '../source-review-text'
import type { Source } from '../intelligence-api'

afterEach(cleanup)
const source: Source = {
  assetId: 'audio',
  name: 'Teacher recording',
  method: 'Transcript',
  error: null,
  reviewed: false,
  segments: [
    {
      id: 'first',
      originalText: 'Roots take up water.',
      correctedText: null,
      page: null,
      startMs: 0,
      endMs: 20000,
    },
    {
      id: 'second',
      originalText: 'Leaves make food.',
      correctedText: null,
      page: null,
      startMs: 20000,
      endMs: 40000,
    },
  ],
}
it('removes trailing extraction whitespace without losing source IDs or internal paragraphs', () => {
  const editorRef = createRef<HTMLDivElement>()
  const material = {
    ...source,
    segments: [
      {
        ...source.segments[0],
        originalText: 'First paragraph.\n\nLast paragraph.\n\n\n\f   ',
      },
      { ...source.segments[1], originalText: '\n\n\n   ' },
    ],
  }
  render(
    <ReviewedTextEditor
      source={material}
      disabled={false}
      editorRef={editorRef}
    />,
  )
  expect(editorRef.current!.textContent).toBe(
    'First paragraph.\n\nLast paragraph.',
  )
  expect(reviewedSegments(editorRef.current!, ['first', 'second'])).toEqual([
    { id: 'first', text: 'First paragraph.\n\nLast paragraph.' },
    { id: 'second', text: '' },
  ])
  expect(material.segments[1].originalText).toBe('\n\n\n   ')
})
it('shows one editor and preserves each source ID when saving normal edits', () => {
  const editorRef = createRef<HTMLDivElement>()
  render(
    <ReviewedTextEditor
      source={source}
      disabled={false}
      editorRef={editorRef}
    />,
  )
  expect(
    screen.getAllByRole('textbox', { name: 'Reviewed text' }),
  ).toHaveLength(1)
  const editor = editorRef.current!
  expect(editor).toHaveTextContent('Roots take up water.Leaves make food.')
  editor.children[1].textContent = 'Leaves help plants make food.'
  expect(reviewedSegments(editor, ['first', 'second'])).toEqual([
    { id: 'first', text: 'Roots take up water.' },
    { id: 'second', text: 'Leaves help plants make food.' },
  ])
  expect(source.segments[1].startMs).toBe(20000)
})
it('keeps all IDs when paragraphs are split or removed in the combined document', () => {
  const editor = document.createElement('div')
  editor.innerHTML =
    '<div data-source-segment="first">One<div>New paragraph</div></div><div data-source-segment="first">Another line</div>'
  expect(reviewedSegments(editor, ['first', 'second'])).toEqual([
    { id: 'first', text: 'One\nNew paragraph\nAnother line' },
    { id: 'second', text: '' },
  ])
  editor.textContent = 'A complete replacement.'
  expect(reviewedSegments(editor, ['first', 'second'])).toEqual([
    { id: 'first', text: 'A complete replacement.' },
    { id: 'second', text: '' },
  ])
})
it('pastes plain text instead of executable HTML and supports a read-only review', () => {
  const editorRef = createRef<HTMLDivElement>()
  const { rerender } = render(
    <ReviewedTextEditor
      source={source}
      disabled={false}
      editorRef={editorRef}
    />,
  )
  const editor = editorRef.current!
  const range = document.createRange()
  range.selectNodeContents(editor.children[0])
  range.collapse(false)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
  fireEvent.paste(editor, {
    clipboardData: { getData: () => '<img src=x onerror="alert(1)">' },
  })
  expect(editor.querySelector('img')).toBeNull()
  expect(editor.textContent).toContain('<img src=x onerror="alert(1)">')
  rerender(
    <ReviewedTextEditor
      source={source}
      disabled={true}
      editorRef={editorRef}
    />,
  )
  expect(editor).toHaveAttribute('contenteditable', 'false')
})
