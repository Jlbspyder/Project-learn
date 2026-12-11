type ErrorDetail = { field?: string; message?: string }

export const generalErrorMessage = 'An error occurred. Please try again.'
const fields: Record<string, string> = {
  gradeBand: 'class level',
  classroomId: 'classroom',
  subjectId: 'subject',
  title: 'lesson title',
  name: 'name',
  displayName: 'name',
  email: 'email address',
  password: 'password',
  notes: 'teaching text',
  description: 'description',
  designation: 'designation',
  teachingSubjects: 'teaching subjects',
  revision: 'saved version',
  code: 'invitation code',
  topics: 'topics',
}

function validationMessage(detail: ErrorDetail) {
  const raw = detail.message ?? ''
  if (
    !/too small|too big|invalid input|invalid (?:id|type|format)|expected .*received/i.test(
      raw,
    )
  )
    return displayErrorMessage(raw)
  const key = detail.field?.split('.').find((part) => part in fields) ?? ''
  const label = fields[key] ?? 'required information'
  if (key === 'gradeBand')
    return 'Please choose a class level, such as Primary 2.'
  if (key === 'revision')
    return 'This page is out of date. Please refresh and try again.'
  if (/too big/i.test(raw)) return `Please shorten the ${label}.`
  const minimum = />=\s*(\d+)/.exec(raw)?.[1]
  if (key === 'password' && minimum)
    return `Please use a password with at least ${minimum} characters.`
  return `Please ${/Id$/.test(key) ? 'choose' : 'enter'} a valid ${label}.`
}

export function requestErrorMessage(status: number, body: unknown): string {
  // Gateway/proxy errors may be HTML or plain text. Never show their diagnostics.
  if (status >= 500 || status === 0) return generalErrorMessage
  const error =
    body && typeof body === 'object' && 'error' in body ? body.error : null
  const payload =
    error && typeof error === 'object'
      ? (error as { message?: unknown; details?: unknown })
      : null
  const details = Array.isArray(payload?.details)
    ? payload.details
        .filter(
          (item): item is ErrorDetail =>
            !!item &&
            typeof item === 'object' &&
            typeof item.message === 'string',
        )
        .map(validationMessage)
        .filter(Boolean)
    : []
  if (details.length) return [...new Set(details)].join(' ')
  const provided = typeof payload?.message === 'string' ? payload.message : ''
  if (
    provided &&
    !/^(?:request failed|invalid input|something went wrong)/i.test(provided)
  )
    return displayErrorMessage(provided)
  if (status === 401) return 'Please sign in again to continue.'
  if (status === 403)
    return 'You do not have access to this. Please check your account.'
  if (status === 404)
    return 'This item is unavailable. Please go back and choose another.'
  if (status === 409)
    return 'This item has changed. Please refresh and try again.'
  if (status === 413)
    return 'This file or text is too large. Please use a smaller one.'
  if (status === 415)
    return 'This file type is not supported. Please choose another file.'
  if (status === 429) return 'Please wait a moment before trying again.'
  if (status === 400 || status === 422)
    return 'Please check the required information and try again.'
  return generalErrorMessage
}

// Shared by API errors, uploads, browser controls and saved processing errors.
export function displayErrorMessage(error: unknown): string {
  const object =
    error && typeof error === 'object'
      ? (error as { message?: unknown; name?: unknown })
      : null
  const text =
    typeof error === 'string'
      ? error
      : typeof object?.message === 'string'
        ? object.message
        : ''
  const name = object?.name
  if (
    name === 'NotAllowedError' ||
    /permission denied|permission dismissed/i.test(text)
  )
    return 'Please allow microphone access and try recording again.'
  if (name === 'NotFoundError' || /requested device not found/i.test(text))
    return 'No microphone was found. Please connect one or upload a recording.'
  if (name === 'NotReadableError')
    return 'Your microphone is busy. Please close other recording apps and try again.'
  if (
    /failed to fetch|fetch failed|load failed|networkerror|network request failed|econnrefused|econnreset/i.test(
      text,
    )
  )
    return 'Unable to connect. Please check your connection and try again.'
  if (/invalid csrf token|invalid request origin/i.test(text))
    return 'Please refresh this page and try again.'
  if (/invalid email or password/i.test(text))
    return 'Your email or password is incorrect. Please try again.'
  if (/request too large|file exceeds upload limit/i.test(text))
    return 'This file is too large. Please choose a smaller file.'
  if (
    /unsupported file|content does not match its type|send the original file bytes/i.test(
      text,
    )
  )
    return 'This file could not be read. Please choose another supported file.'
  if (/recording exceeds the duration limit/i.test(text))
    return 'This recording is too long. Please upload a shorter recording.'
  if (/position exceeds recording duration/i.test(text))
    return 'Please reopen the lesson and choose where to resume listening.'
  if (/invalid id$/i.test(text))
    return 'This link is unavailable. Please open the item from your dashboard.'
  if (/invitation is invalid, expired, revoked or exhausted/i.test(text))
    return 'This invitation has expired or is unavailable. Please ask your teacher for a new one.'
  if (/^(teacher|pupil) access required$/i.test(text))
    return 'Please sign in with the correct account to continue.'
  if (/pupil self-registration is disabled/i.test(text))
    return 'Please ask your teacher how to create your account.'
  if (/^(?:.+ )?not found(?: or already revoked)?$/i.test(text))
    return 'This item is unavailable. Please go back and choose another.'
  if (/already enrolled in this classroom/i.test(text))
    return 'You have already joined this classroom. Please open it from your dashboard.'
  if (/interactive learning is not enabled yet/i.test(text))
    return 'Interactive learning is not available yet. Please read or listen to the lesson instead.'
  if (/provider rate limit reached/i.test(text))
    return 'Lesson preparation is busy. Please wait a moment and retry.'
  if (
    /unknown lesson evidence|invalid fraction|invalid answer choices|invalid target fraction|unsafe activity response|unknown illustration|invalid object count|grading disagrees|missing picture|missing fraction|explanation needs evidence|output references missing|invalid multiple-choice|invalid true\/false|duplicate segment ids|invalid transcript timestamps|ai response schema rejected|ai provider failed|provider request failed|ai response validation/i.test(
      text,
    )
  )
    return 'The lesson could not be prepared. Please review your materials and try again.'
  if (/progress could not be saved/i.test(text))
    return 'Your listening position could not be saved. Please check your connection and try again.'
  if (
    !text ||
    /^(?:request failed|something went wrong|invalid input|internal server error|bad gateway|service unavailable|upload failed|processing failed)|invalid json|returned a response this page could not read|local (?:api )?server|api terminal|npm\.cmd|database|server problem|typeerror|syntaxerror|unexpected token|<!doctype|<html/i.test(
      text,
    )
  )
    return generalErrorMessage
  return text
}
