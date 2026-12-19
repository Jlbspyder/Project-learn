import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FaExpand, FaCompress, FaEllipsisH } from 'react-icons/fa'
import { api, useSession } from '../../api'
import type { Asset, Lesson } from '../../lesson-api'
import { AudioPlayer } from '../AudioPlayer'
import { ErrorMessage } from '../ui'
import { PdfReader } from '../PdfReader'
import { fileTitle } from '../../file-title'

export function LessonReader() {
  const { id } = useParams()
  const lesson = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api<Lesson>(`/lessons/${id}`),
  })
  const value = lesson.data
  return (
    <>
      <Link to="/teacher/lessons">Back to lesson library</Link>
      <ErrorMessage error={lesson.error} />
      {lesson.isPending && <p role="status">Opening lesson…</p>}
      {lesson.isError && (
        <button onClick={() => void lesson.refetch()}>Retry lesson</button>
      )}
      {value && (
        <>
          <h1 className="teacher-lesson-title">
            <mark>{value.title}</mark>
          </h1>
          <p>
            {value.subject.name} · {value.gradeBand} · Teacher reading preview
          </p>
          <p>
            <Link to={`/teacher/lessons/${id}/edit`}>
              Edit lesson & upload files
            </Link>
            {' · '}
            <Link to={`/teacher/lessons/${id}/review`}>
              Process & review lesson
            </Link>
          </p>
          {value.assets.some((a) => a.kind === 'MATERIAL') && (
            <section>
              <ul>
                {value.assets
                  .filter((a) => a.kind === 'MATERIAL')
                  .map((asset) => (
                    <li key={asset.id}>
                      <Link
                        className="primary-link"
                        to={`/materials/${asset.id}`}
                      >
                        Read {fileTitle(asset.originalName)}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          )}
          {!!value.notes && (
            <article
              className="card reading-page teacher-lesson-notes"
              aria-label="Lesson material"
            >
              <div className="lesson-text">{value.notes}</div>
            </article>
          )}
          {value.assets.some((a) => a.kind === 'AUDIO') && (
            <section className="card">
              <h2>Listen to the lesson</h2>
              {value.assets
                .filter((a) => a.kind === 'AUDIO')
                .map((asset) => (
                  <AudioPlayer key={asset.id} asset={asset} />
                ))}
            </section>
          )}
        </>
      )}
    </>
  )
}

export function MaterialReader() {
  const [search] = useSearchParams()
  const surface = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    const changed = () => {
      if (!document.fullscreenElement) setExpanded(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('fullscreenchange', changed)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  const { id } = useParams()
  const user = useSession((state) => state.session?.user)
  const [fontSize, setFontSize] = useState(20)
  const [zoom, setZoom] = useState(100)
  const [imageError, setImageError] = useState(false)
  const asset = useQuery({
    queryKey: ['material', id],
    queryFn: () => api<Asset & { lessonId: string }>(`/assets/${id}`),
  })
  const isWord =
    asset.data?.mimeType === 'application/msword' ||
    asset.data?.mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const text = useQuery({
    queryKey: ['material-text', id],
    enabled: asset.data?.mimeType === 'text/plain' || isWord,
    queryFn: async () => {
      const response = await fetch(
        isWord ? `/api/assets/${id}/text` : `/api/assets/${id}/content?view=1`,
        {
          credentials: 'same-origin',
        },
      )
      if (!response.ok)
        throw new Error(
          'This document could not be opened. Your access may have changed; return to your lesson and try again.',
        )
      return response.text()
    },
  })
  const value = asset.data
  return (
    <div
      ref={surface}
      className={`reader-surface${expanded ? ' reader-expanded' : ''}`}
    >
      <Link
        to={
          user?.role === 'TEACHER' && value
            ? `/teacher/lessons/${value.lessonId}/read`
            : '/pupil'
        }
      >
        {user?.role === 'TEACHER' ? 'Back to lesson' : 'Back to your lessons'}
      </Link>
      <ErrorMessage error={asset.error || text.error} />
      {(asset.isError || text.isError) && (
        <button
          onClick={() => {
            void asset.refetch()
            if (value?.mimeType === 'text/plain' || isWord) void text.refetch()
          }}
        >
          Retry document
        </button>
      )}
      {asset.isPending && <p role="status">Opening reading view…</p>}
      {value && (
        <>
          <h1 className="reader-title">
            <mark>{fileTitle(value.originalName)}</mark>
          </h1>
          <div className="reader-toolbar">
            <button
              className="reader-icon-button"
              aria-label={expanded ? 'Exit full screen' : 'Expand reader'}
              title={expanded ? 'Exit full screen' : 'Expand reader'}
              onClick={() => {
                if (expanded) {
                  setExpanded(false)
                  if (document.fullscreenElement === surface.current)
                    void document.exitFullscreen().catch(() => {})
                } else {
                  setExpanded(true)
                  void surface.current?.requestFullscreen?.().catch(() => {})
                }
              }}
            >
              {expanded ? (
                <FaCompress aria-hidden="true" />
              ) : (
                <FaExpand aria-hidden="true" />
              )}
            </button>
            <details
              className="reader-options"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false
                  event.currentTarget.querySelector('summary')?.focus()
                }
              }}
            >
              <summary aria-label="Reader options" title="Reader options">
                <FaEllipsisH aria-hidden="true" />
              </summary>
              <div className="reader-options-panel">
                {(value.mimeType === 'text/plain' || isWord) && (
                  <label>
                    Text size
                    <select
                      value={fontSize}
                      onChange={(event) =>
                        setFontSize(Number(event.target.value))
                      }
                    >
                      {[16, 20, 24, 28].map((size) => (
                        <option key={size} value={size}>
                          {size}px
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {value.mimeType.startsWith('image/') && (
                  <label>
                    Image zoom
                    <select
                      value={zoom}
                      onChange={(event) => setZoom(Number(event.target.value))}
                    >
                      {[75, 100, 125, 150, 200].map((size) => (
                        <option key={size} value={size}>
                          {size}%
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <a
                  href={`/api/assets/${id}/content`}
                  download={value.originalName}
                >
                  Download original
                </a>
              </div>
            </details>
          </div>
          {value.mimeType === 'application/pdf' && (
            <PdfReader
              assetId={id!}
              initialPage={Number(search.get('page')) || 1}
            />
          )}
          {(value.mimeType === 'text/plain' || isWord) && (
            <article
              className="card reading-page"
              style={{ fontSize }}
              aria-label="Document text"
            >
              {text.isPending ? (
                <p role="status">Loading document…</p>
              ) : (
                <div className="lesson-text">{text.data}</div>
              )}
            </article>
          )}
          {value.mimeType.startsWith('image/') && (
            <section
              className="card image-reading-view"
              aria-label="Image reading view"
            >
              {imageError && (
                <p role="alert">
                  The image could not be loaded. Retry the document or open the
                  original.
                </p>
              )}
              <img
                src={`/api/assets/${id}/content?view=1`}
                alt={value.originalName}
                onError={() => setImageError(true)}
                style={{ width: `${zoom}%`, maxWidth: 'none' }}
              />
            </section>
          )}
          {value.kind === 'AUDIO' && (
            <section className="card">
              <AudioPlayer asset={value} />
            </section>
          )}
        </>
      )}
    </div>
  )
}
