import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type Asset,
  type AssignedLesson,
  type ListeningProgress,
  saveProgress,
  usePlayerPreferences,
} from '../lesson-api'
import { ErrorMessage } from './ui'
import { FaBackward, FaForward, FaPlay, FaPause } from 'react-icons/fa'
import { fileTitle } from '../file-title'

export function AudioPlayer({
  asset,
  assignmentId,
  progress,
}: {
  asset: Asset
  assignmentId?: string
  progress?: ListeningProgress
}) {
  const player = useRef<HTMLAudioElement>(null)
  const initialPosition = useRef(progress?.positionMs ?? 0)
  const lastSaved = useRef(-1)
  const latest = useRef({
    positionMs: progress?.positionMs ?? 0,
    completed: progress?.completed ?? false,
  })
  const cache = useQueryClient()
  const speed = usePlayerPreferences((state) => state.speed)
  const [mediaError, setMediaError] = useState<unknown>(null)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const mutation = useMutation({
    scope: { id: `progress-${assignmentId}-${asset.id}` },
    mutationFn: (value: { positionMs: number; completed: boolean }) =>
      saveProgress(assignmentId!, asset.id, value.positionMs, value.completed),
    onSuccess: (result) => {
      if (result)
        cache.setQueryData<AssignedLesson>(
          ['assignment', assignmentId],
          (previous) =>
            previous
              ? {
                  ...previous,
                  progress: [
                    ...previous.progress.filter((p) => p.assetId !== asset.id),
                    result,
                  ],
                }
              : previous,
        )
      void cache.invalidateQueries({ queryKey: ['assignments'] })
    },
  })
  const save = (completed = false) => {
    const audio = player.current
    if (!audio || !Number.isFinite(audio.currentTime)) return
    const positionMs = Math.round(audio.currentTime * 1000)
    latest.current = {
      positionMs,
      completed: latest.current.completed || completed,
    }
    if (assignmentId) {
      lastSaved.current = positionMs
      mutation.mutate(latest.current)
    }
  }
  const syncPosition = () => {
    const currentTime = player.current?.currentTime
    if (currentTime === undefined || !Number.isFinite(currentTime)) return
    setPosition(currentTime)
    latest.current.positionMs = Math.round(currentTime * 1000)
  }
  const seek = (seconds: number) => {
    const audio = player.current
    if (!audio) return
    const limit =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : duration
    audio.currentTime = Math.max(0, Math.min(seconds, limit || Infinity))
    syncPosition()
  }
  useEffect(() => {
    const audio = player.current
    if (!audio) return
    let frame = 0
    const update = () => {
      if (Number.isFinite(audio.currentTime)) setPosition(audio.currentTime)
      if (!audio.paused && !audio.ended) frame = requestAnimationFrame(update)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      update()
    }
    const stop = () => cancelAnimationFrame(frame)
    audio.addEventListener('play', start)
    audio.addEventListener('pause', stop)
    audio.addEventListener('ended', stop)
    return () => {
      stop()
      audio.removeEventListener('play', start)
      audio.removeEventListener('pause', stop)
      audio.removeEventListener('ended', stop)
    }
  }, [asset.id])
  useEffect(() => {
    if (player.current) player.current.playbackRate = speed
  }, [speed])
  useEffect(() => {
    if (!assignmentId) return
    const flush = () => {
      void saveProgress(
        assignmentId,
        asset.id,
        latest.current.positionMs,
        latest.current.completed,
        true,
      ).catch(() => {})
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hidden)
      flush()
    }
  }, [assignmentId, asset.id])
  const time = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
  return (
    <section className="audio-player" aria-label={asset.originalName}>
      <h3>{fileTitle(asset.originalName)}</h3>
      <p className="eyebrow">Original teacher recording</p>
      <audio
        ref={player}
        preload="metadata"
        src={`/api/assets/${asset.id}/content`}
        aria-label={`Play ${asset.originalName}`}
        onLoadedMetadata={() => {
          const audio = player.current!
          if (Number.isFinite(audio.duration)) {
            setDuration(audio.duration)
            audio.currentTime = Math.min(
              initialPosition.current / 1000,
              audio.duration,
            )
          } else if (initialPosition.current)
            audio.currentTime = initialPosition.current / 1000
          if (!Number.isFinite(audio.duration) && asset.durationMs)
            setDuration(asset.durationMs / 1000)
          audio.playbackRate = speed
          syncPosition()
        }}
        onDurationChange={() => {
          const value = player.current?.duration
          if (value && Number.isFinite(value)) setDuration(value)
        }}
        onTimeUpdate={() => {
          const audio = player.current!
          setPosition(audio.currentTime)
          latest.current.positionMs = Math.round(audio.currentTime * 1000)
          if (
            assignmentId &&
            Math.abs(latest.current.positionMs - lastSaved.current) >= 5000 &&
            !mutation.isPending
          )
            save()
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false)
          save()
        }}
        onSeeked={() => {
          syncPosition()
          save()
        }}
        onEnded={() => {
          setPlaying(false)
          syncPosition()
          save(true)
        }}
        onError={() =>
          setMediaError(
            new Error(
              'Audio could not be loaded. Check your connection or ask your teacher for a supported recording.',
            ),
          )
        }
      />
      <div className="audio-timeline">
        <button
          className="audio-play-toggle"
          aria-label={playing ? 'Pause recording' : 'Play recording'}
          onClick={async () => {
            const audio = player.current
            if (!audio) return
            if (!audio.paused) audio.pause()
            else {
              try {
                await audio.play()
              } catch {
                setMediaError(
                  new Error(
                    'This recording could not be played. Please try again.',
                  ),
                )
              }
            }
          }}
        >
          {playing ? (
            <FaPause aria-hidden="true" />
          ) : (
            <FaPlay aria-hidden="true" />
          )}
        </button>
        <input
          aria-label="Seek recording"
          className="audio-seek"
          type="range"
          min="0"
          max={duration || 0}
          step="0.1"
          value={Math.min(position, duration)}
          disabled={!duration}
          style={{
            background: `linear-gradient(to right, #a33160 ${duration ? Math.min(100, (position / duration) * 100) : 0}%, #ded5d9 0%)`,
          }}
          onChange={(event) => seek(Number(event.target.value))}
        />
      </div>
      <div className="actions audio-controls">
        <button
          aria-label="Rewind 10 seconds"
          title="Rewind 10 seconds"
          onClick={() => {
            if (player.current) seek(player.current.currentTime - 10)
          }}
        >
          <FaBackward aria-hidden="true" />
        </button>
        <button
          aria-label="Forward 10 seconds"
          title="Forward 10 seconds"
          onClick={() => {
            if (player.current) seek(player.current.currentTime + 10)
          }}
        >
          <FaForward aria-hidden="true" />
        </button>
      </div>
      <p className="audio-duration">
        {duration ? time(duration) : 'duration loading'}
      </p>
      {assignmentId && (
        <p role="status">
          {mutation.isPending
            ? 'Saving listening position…'
            : mutation.isSuccess
              ? 'Listening position saved'
              : 'Your listening position is saved as you listen.'}
        </p>
      )}
      <ErrorMessage error={mutation.error || mediaError} />
      {mutation.isError && (
        <button onClick={() => save()}>Retry saving position</button>
      )}
      {!!mediaError && (
        <button
          onClick={() => {
            setMediaError(null)
            player.current?.load()
          }}
        >
          Retry audio
        </button>
      )}
    </section>
  )
}
