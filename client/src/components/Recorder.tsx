import { useEffect, useRef, useState } from 'react'
import { ErrorMessage } from './ui'

const formats = [
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/webm',
]
export function Recorder({
  upload,
  busy,
  onPendingChange,
}: {
  upload: (blob: Blob, name: string, durationMs?: number) => Promise<void>
  busy: boolean
  onPendingChange?: (pending: boolean) => void
}) {
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const alive = useRef(true)
  const [state, setState] = useState('idle')
  const [recording, setRecording] = useState<{
    blob: Blob
    url: string
    durationMs: number
  } | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    onPendingChange?.(
      !!recording || ['requesting', 'recording', 'paused'].includes(state),
    )
  }, [recording, state, onPendingChange])
  useEffect(() => {
    if (!recording && state !== 'recording' && state !== 'paused') return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [recording, state])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (recorder.current?.state !== 'inactive') recorder.current?.stop()
      stream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])
  useEffect(
    () => () => {
      if (recording) URL.revokeObjectURL(recording.url)
    },
    [recording],
  )
  async function start() {
    setError(null)
    setState('requesting')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      )
        throw new Error(
          'Browser recording is unavailable. Use HTTPS or localhost, or upload a recording instead.',
        )
      const mimeType = formats.find((format) =>
        MediaRecorder.isTypeSupported(format),
      )
      if (!mimeType)
        throw new Error(
          'No supported recording format. Please upload an audio file instead.',
        )
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      stream.current = media
      const next = new MediaRecorder(media, { mimeType })
      recorder.current = next
      const chunks: Blob[] = []
      let size = 0,
        elapsed = 0,
        started = performance.now()
      next.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data)
          size += event.data.size
        }
        if (size > 50 * 1024 * 1024 && next.state !== 'inactive') {
          setError(
            new Error(
              'Recording reached the 50 MB limit. Shorten it before uploading.',
            ),
          )
          next.stop()
        }
      }
      next.onpause = () => {
        elapsed += performance.now() - started
        started = 0
        if (alive.current) setState('paused')
      }
      next.onresume = () => {
        started = performance.now()
        if (alive.current) setState('recording')
      }
      next.onerror = () => {
        if (alive.current)
          setError(
            new Error(
              'Recording was interrupted. Preview any recovered audio or record again.',
            ),
          )
        if (next.state !== 'inactive') next.stop()
      }
      next.onstop = () => {
        clearTimeout(timer)
        media.getTracks().forEach((track) => track.stop())
        if (!alive.current) return
        const durationMs = Math.max(
          1,
          Math.round(
            elapsed +
              (next.state === 'inactive' && started
                ? performance.now() - started
                : 0),
          ),
        )
        const blob = new Blob(chunks, { type: next.mimeType })
        if (blob.size)
          setRecording({ blob, url: URL.createObjectURL(blob), durationMs })
        else setError(new Error('No audio was captured. Please record again.'))
        setState('idle')
      }
      // A lost device stops capture and preserves the captured chunks for preview.
      media.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (next.state !== 'inactive') {
            if (alive.current)
              setError(
                new Error(
                  'Microphone disconnected. Check the recovered recording.',
                ),
              )
            next.stop()
          }
        }
      })
      next.start(1000)
      setState('recording')
      timer = setTimeout(() => {
        if (next.state !== 'inactive') next.stop()
      }, 3600_000)
    } catch (cause) {
      clearTimeout(timer)
      stream.current?.getTracks().forEach((track) => track.stop())
      if (alive.current) {
        setState('idle')
        setError(
          cause instanceof DOMException && cause.name === 'NotAllowedError'
            ? new Error(
                'Microphone access denied. Allow access in your browser or upload a recording.',
              )
            : cause,
        )
      }
    }
  }
  const active = state === 'recording' || state === 'paused'
  return (
    <section aria-label="Record teacher audio">
      <h3>Record your lesson</h3>
      <p>Keep the original teacher voice. Record up to 60 minutes / 50 MB.</p>
      <ErrorMessage error={error} />
      <div className="actions">
        {!active && (
          <button
            type="button"
            disabled={busy || state === 'requesting' || !!recording}
            onClick={() => void start()}
          >
            {state === 'requesting'
              ? 'Waiting for microphone…'
              : 'Start recording'}
          </button>
        )}
        {active && (
          <>
            <button
              type="button"
              onClick={() =>
                state === 'paused'
                  ? recorder.current?.resume()
                  : recorder.current?.pause()
              }
            >
              {state === 'paused' ? 'Resume recording' : 'Pause recording'}
            </button>
            <button type="button" onClick={() => recorder.current?.stop()}>
              Stop recording
            </button>
          </>
        )}
      </div>
      {active && (
        <p role="status">
          {state === 'paused' ? 'Recording paused' : 'Recording in progress'}
        </p>
      )}
      {recording && (
        <>
          <audio controls src={recording.url} aria-label="Preview recording" />
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setError(null)
                try {
                  await upload(
                    recording.blob,
                    `teacher-recording.${recording.blob.type.includes('mp4') ? 'm4a' : recording.blob.type.includes('ogg') ? 'ogg' : 'webm'}`,
                    recording.durationMs,
                  )
                  setRecording(null)
                } catch (cause) {
                  setError(cause)
                }
              }}
            >
              Save recording
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRecording(null)}
            >
              Discard and re-record
            </button>
          </div>
        </>
      )}
    </section>
  )
}
