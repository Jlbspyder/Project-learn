import { api, ApiError, useSession } from './api'
import { create } from 'zustand'
import { requestErrorMessage } from './error-messages'

export type Asset = {
  id: string
  kind: 'AUDIO' | 'MATERIAL'
  originalName: string
  mimeType: string
  size: number
  durationMs: number | null
  extractionStatus: string
  extractedText: string | null
}
export type Lesson = {
  id: string
  createdAt: string
  uploadedAt?: string | null
  materialTypes?: string[]
  subjectId: string
  workflowClassroomId?: string | null
  preparedVersionId?: string | null
  title: string
  description: string
  gradeBand: string
  objectives: string[]
  notes: string
  tutoringInstructions: string
  manualQuestions: { prompt: string; expectedAnswer: string }[]
  status: string
  revision: number
  subject: { name: string }
  assets: Asset[]
  versions: { id: string; version: number }[]
}
export type Assignment = {
  id: string
  lessonVersionId?: string
  classroomId: string
  classroom: {
    name: string
    teacher?: { displayName: string; avatarUrl?: string | null }
  }
  dueAt: string | null
  progress: ListeningProgress[]
  lessonVersion: {
    title: string
    subjectName: string
    version: number
    lessonId?: string
  }
  learningState?: 'NEW' | 'ONGOING' | 'LISTENED'
  resumeSessionId?: string | null
}

export function audioDuration(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const audio = new Audio()
    const finish = (value?: number) => {
      clearTimeout(timer)
      audio.onloadedmetadata = null
      audio.onerror = null
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = setTimeout(() => finish(), 5000)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () =>
      finish(
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 1000)
          : undefined,
      )
    audio.onerror = () => finish()
    audio.src = url
  })
}
export type ListeningProgress = {
  assetId: string
  positionMs: number
  completed: boolean
}
export type AssignedLesson = {
  id: string
  teacher?: { displayName: string; avatarUrl?: string | null }
  classroomName: string
  dueAt: string | null
  lessonVersion: Pick<
    Lesson,
    'title' | 'description' | 'objectives' | 'notes' | 'gradeBand'
  > & { manualQuestions: { prompt: string }[] }
  assets: Asset[]
  progress: ListeningProgress[]
}

// Shared player preference only. Persisted lessons and listening positions belong to Query.
export const usePlayerPreferences = create<{
  speed: number
  setSpeed: (speed: number) => void
}>((set) => ({ speed: 1, setSpeed: (speed) => set({ speed }) }))
export const saveProgress = async (
  assignmentId: string,
  assetId: string,
  positionMs: number,
  completed: boolean,
  keepalive = false,
): Promise<ListeningProgress | void> => {
  if (!keepalive)
    return api<ListeningProgress>(
      `/assignments/${assignmentId}/progress`,
      'PUT',
      { assetId, positionMs, completed },
    )
  return fetch(`/api/assignments/${assignmentId}/progress`, {
    method: 'PUT',
    credentials: 'same-origin',
    keepalive: true,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': useSession.getState().session?.csrfToken ?? '',
    },
    body: JSON.stringify({ assetId, positionMs, completed }),
  }).then(async (r) => {
    if (!r.ok)
      throw new ApiError(
        requestErrorMessage(r.status, await r.json().catch(() => null)),
        r.status,
      )
  })
}
export function uploadAsset(
  lessonId: string,
  blob: Blob,
  name: string,
  durationMs: number | undefined,
  onProgress: (percent: number) => void,
) {
  return new Promise<Asset>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `/api/lessons/${lessonId}/assets`)
    request.timeout = 120000
    const extension = name.split('.').pop()?.toLowerCase() ?? ''
    const fileTypes: Record<string, string> = {
      wav: 'audio/wav',
      mp3: 'audio/mpeg',
      webm: 'audio/webm',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      txt: 'text/plain',
    }
    request.setRequestHeader(
      'Content-Type',
      fileTypes[extension] ?? blob.type ?? 'application/octet-stream',
    )
    request.setRequestHeader('X-File-Name', name.replace(/[^\x20-\x7e]/g, '_'))
    request.setRequestHeader(
      'X-CSRF-Token',
      useSession.getState().session?.csrfToken ?? '',
    )
    if (durationMs)
      request.setRequestHeader('X-Duration-Ms', String(Math.round(durationMs)))
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onerror = () =>
      reject(
        new Error('Upload interrupted. Your file is still available to retry.'),
      )
    request.ontimeout = () =>
      reject(new Error('This upload took too long. Please try again.'))
    request.onload = () => {
      let body
      try {
        body = JSON.parse(request.responseText)
      } catch {
        reject(
          new ApiError(
            requestErrorMessage(request.status, null),
            request.status,
          ),
        )
        return
      }
      if (request.status >= 200 && request.status < 300) resolve(body)
      else {
        if (request.status === 401) useSession.getState().setSession(null)
        reject(
          new ApiError(
            requestErrorMessage(request.status, body),
            request.status,
          ),
        )
      }
    }
    request.send(blob)
  })
}
