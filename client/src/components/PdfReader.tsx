import { useEffect, useId, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ErrorMessage } from './ui'

export function PdfReader({
  assetId,
  initialPage = 1,
}: {
  assetId: string
  initialPage?: number
}) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(600)
  const [error, setError] = useState<unknown>(null),
    [retry, setRetry] = useState(0)
  const [renderedPage, setRenderedPage] = useState(0),
    [pageText, setPageText] = useState('')
  const descriptionId = useId()
  useEffect(() => {
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(200, entries[0].contentRect.width)),
    )
    if (host.current) observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    let stopped = false
    let task: { destroy: () => Promise<void> } | undefined
    void import('pdfjs-dist')
      .then(async (pdf) => {
        if (stopped) return
        pdf.GlobalWorkerOptions.workerSrc = workerUrl
        const loading = pdf.getDocument({
          url: `/api/assets/${assetId}/content?view=1`,
          withCredentials: true,
          useSystemFonts: true,
        })
        task = loading
        const result = await loading.promise
        if (!stopped) {
          setDocument(result)
          setPage(
            Math.max(
              1,
              Math.min(result.numPages, Math.trunc(initialPage) || 1),
            ),
          )
        }
      })
      .catch(() => {
        if (!stopped)
          setError(
            new Error(
              'This PDF could not be opened. It may be damaged, password-protected, or no longer available to you.',
            ),
          )
      })
    return () => {
      stopped = true
      void task?.destroy()
    }
  }, [assetId, retry, initialPage])
  useEffect(() => {
    if (!document) return
    let stopped = false,
      render: RenderTask | undefined
    void document
      .getPage(page)
      .then(async (pdfPage) => {
        if (stopped || !canvas.current) return
        const viewport = pdfPage.getViewport({
          scale: (width / pdfPage.getViewport({ scale: 1 }).width) * zoom,
        })
        const target = canvas.current,
          ratio = window.devicePixelRatio || 1
        target.width = Math.floor(viewport.width * ratio)
        target.height = Math.floor(viewport.height * ratio)
        target.style.width = `${viewport.width}px`
        target.style.height = `${viewport.height}px`
        render = pdfPage.render({
          canvas: target,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        })
        await render.promise
        const text = await pdfPage.getTextContent()
        if (!stopped) {
          setPageText(
            text.items.map((item) => ('str' in item ? item.str : '')).join(' '),
          )
          setRenderedPage(page)
        }
      })
      .catch(() => {
        if (!stopped)
          setError(
            new Error(
              'This PDF page could not be displayed. Download the original or retry.',
            ),
          )
      })
    return () => {
      stopped = true
      render?.cancel()
    }
  }, [document, page, zoom, width])
  return (
    <section className="card pdf-reading-view" aria-label="PDF reading view">
      <ErrorMessage error={error} />
      {!!error && (
        <button
          onClick={() => {
            setError(null)
            setDocument(null)
            setRenderedPage(0)
            setRetry((value) => value + 1)
          }}
        >
          Retry PDF
        </button>
      )}
      {!document && !error && <p role="status">Loading PDF pages…</p>}
      {document && (
        <div className="pdf-size-controls">
          <select
            aria-label="PDF zoom"
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
          >
            {[0.75, 1].map((value) => (
              <option key={value} value={value}>
                {value === 1 ? 'Fit width' : `${Math.round(value * 100)}%`}
              </option>
            ))}
          </select>
        </div>
      )}
      <div ref={host} className="pdf-page-scroll">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`PDF page ${page}`}
          aria-describedby={descriptionId}
          data-rendered={renderedPage === page && renderedPage > 0}
        />
        <p id={descriptionId} className="visually-hidden">
          {pageText}
        </p>
      </div>
      {document && (
        <nav className="pdf-pagination" aria-label="Document page navigation">
          <button
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </button>
          <span className="pdf-page-number" aria-live="polite">
            {page} of {document.numPages}
          </span>
          <button
            disabled={page >= document.numPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  )
}
