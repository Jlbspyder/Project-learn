import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, useSession, type User } from '../api'
import { requestErrorMessage } from '../error-messages'
import { ActionForm, ErrorMessage } from './ui'
import { TeacherAvatar } from './TeacherAvatar'

type Style = 'CARICATURE' | 'CHARACTER'
type PictureState = {
  user: User
  photoUrl: string | null
  caricatureUrl: string | null
  characterUrl: string | null
  previewUrl: string | null
  previewStyle: Style
  generating: boolean
  generationAvailable: boolean
  kind: string
}
export function ProfilePictureEditor() {
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [style, setStyle] = useState<Style | ''>('')
  const picture = useQuery({
    queryKey: ['profile-avatar'],
    queryFn: () => api<PictureState>('/profile/avatar'),
    refetchInterval: (query) => (query.state.data?.generating ? 2000 : false),
  })
  const value = picture.data
  async function update(action: () => Promise<PictureState>) {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      const session = useSession.getState().session
      if (session)
        useSession.getState().setSession({ ...session, user: result.user })
      cache.setQueryData(['profile-avatar'], result)
      await cache.invalidateQueries({ queryKey: ['profile-avatar'] })
      await cache.invalidateQueries({ queryKey: ['dashboard'] })
      await cache.invalidateQueries({ queryKey: ['assignments'] })
    } catch (cause) {
      setError(cause)
      throw cause
    } finally {
      setBusy(false)
    }
  }
  const disabled = busy || !!value?.generating
  const options = value
    ? [
        {
          kind: 'PHOTO',
          title: 'Your photo',
          url: value.photoUrl,
          preview: false,
        },
        ...(['CARICATURE', 'CHARACTER'] as const).flatMap((kind) => {
          const preview = !!value.previewUrl && value.previewStyle === kind
          const url = preview
            ? value.previewUrl
            : kind === 'CARICATURE'
              ? value.caricatureUrl
              : value.characterUrl
          return url || style === kind
            ? [
                {
                  kind,
                  title: kind === 'CARICATURE' ? 'Caricature' : '3D character',
                  url,
                  preview,
                },
              ]
            : []
        }),
      ]
    : []
  return (
    <section className="profile-picture-editor" aria-labelledby="picture-title">
      <h3 id="picture-title">Your profile picture</h3>
      <ErrorMessage error={error || picture.error} />
      {picture.isError && (
        <button onClick={() => void picture.refetch()}>Try again</button>
      )}
      {value && (
        <>
          <div className="avatar-choices">
            {options.map((option) => (
              <div className="avatar-choice" key={option.kind}>
                <div className="avatar-preview">
                  {option.url ? (
                    <img
                      src={option.url}
                      alt={
                        option.kind === 'PHOTO'
                          ? 'Your uploaded photo'
                          : `${option.title} preview`
                      }
                    />
                  ) : (
                    <TeacherAvatar name={value.user.displayName} />
                  )}
                </div>
                <h4>{option.title}</h4>
                {option.url &&
                  (option.preview || value.kind !== option.kind) && (
                    <button
                      disabled={
                        disabled ||
                        (!option.preview && value.kind === option.kind)
                      }
                      onClick={() =>
                        void update(() =>
                          api('/profile/avatar', 'PATCH', {
                            kind: option.preview ? 'PREVIEW' : option.kind,
                            revision: value.user.avatarRevision,
                          }),
                        ).catch(() => {})
                      }
                    >
                      {`Use ${option.title === 'Your photo' ? 'photo' : option.kind === 'CHARACTER' ? '3D character' : 'caricature'}`}
                    </button>
                  )}
              </div>
            ))}
          </div>
          <ActionForm
            label="Upload photo"
            disabled={disabled}
            successMessage="Photo updated."
            submit={async (data) => {
              const file = data.get('photo')
              if (
                !(file instanceof File) ||
                !file.size ||
                file.size > 5 * 1024 * 1024
              )
                throw new Error(
                  'Please choose a PNG or JPEG photo smaller than 5 MB.',
                )
              await update(async () => {
                const response = await fetch('/api/profile/avatar/photo', {
                  method: 'POST',
                  headers: {
                    'Content-Type': file.type,
                    'X-CSRF-Token':
                      useSession.getState().session?.csrfToken ?? '',
                  },
                  body: file,
                })
                const result = await response.json().catch(() => null)
                if (!response.ok)
                  throw new Error(requestErrorMessage(response.status, result))
                return result as PictureState
              })
              setStyle('')
            }}
          >
            <label>
              Choose profile photo
              <input
                name="photo"
                type="file"
                required
                accept="image/png,image/jpeg"
              />
            </label>
            <p className="muted">PNG or JPEG, up to 5 MB.</p>
          </ActionForm>
          {value.photoUrl && (
            <div className="create-caricature">
              <label>
                Turn your photo into (optional)
                <select
                  value={style}
                  disabled={disabled}
                  onChange={(e) => setStyle(e.target.value as Style | '')}
                >
                  <option value="">Keep my photo</option>
                  <option value="CARICATURE">Caricature</option>
                  <option value="CHARACTER">3D character</option>
                </select>
              </label>
              {style && (
                <>
                  <p>
                    Uses OpenAI and your AI allowance. Preview before choosing
                    your profile picture.
                  </p>
                  <button
                    disabled={
                      disabled ||
                      !value.generationAvailable ||
                      !!value.user.isGuest
                    }
                    onClick={() =>
                      void update(() =>
                        api('/profile/avatar/generate', 'POST', {
                          requestId: crypto.randomUUID(),
                          style,
                        }),
                      ).catch(() => {})
                    }
                  >
                    {disabled
                      ? 'Please wait…'
                      : style === 'CHARACTER'
                        ? 'Create 3D character'
                        : 'Create caricature'}
                  </button>
                  {value.user.isGuest ? (
                    <p>
                      <Link to="/register">Create an account</Link> to create a
                      character.
                    </p>
                  ) : (
                    !value.generationAvailable && (
                      <p>
                        Character creation is not available yet. You can use
                        your photo.
                      </p>
                    )
                  )}
                </>
              )}
              {value.generating && (
                <p role="status">
                  Creating your picture. You can return here to preview it.
                </p>
              )}
            </div>
          )}
          <div className="picture-actions">
            <button
              disabled={disabled || value.kind === 'DEFAULT'}
              onClick={() =>
                void update(() =>
                  api('/profile/avatar', 'PATCH', {
                    kind: 'DEFAULT',
                    revision: value.user.avatarRevision,
                  }),
                ).catch(() => {})
              }
            >
              Use default avatar
            </button>
            {(value.photoUrl ||
              value.caricatureUrl ||
              value.characterUrl ||
              value.previewUrl) && (
              <button
                className="secondary-action"
                disabled={disabled}
                onClick={() => {
                  if (
                    window.confirm(
                      'Remove your photo and characters? Your profile will use the default avatar.',
                    )
                  )
                    void update(() => api('/profile/avatar', 'DELETE'))
                      .then(() => setStyle(''))
                      .catch(() => {})
                }}
              >
                Remove all pictures
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
