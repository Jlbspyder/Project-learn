import type {
  Source,
  Content,
  ReviewQuestion,
} from '../../server/intelligence/contracts'
export type { Source, Content, ReviewQuestion }
export type ReviewContent = Omit<Content, 'questions'> & {
  questions: ReviewQuestion[]
}
export type Knowledge = {
  id: string
  lessonVersionId: string
  sequence: number
  revision: number
  status: string
  sources: Source[]
  content: ReviewContent
  approvedAt: string | null
}
export type Workspace = {
  configured: boolean
  lesson: { id: string; title: string }
  versions: { id: string; version: number; assetIds: string[] }[]
  assets: {
    id: string
    kind: string
    originalName: string
    mimeType: string
    durationMs: number | null
  }[]
  knowledge: Knowledge[]
  jobs: {
    id: string
    lessonVersionId: string
    kind: string
    status: string
    attempts: number
    error: string | null
  }[]
}
