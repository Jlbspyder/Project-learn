import { useState } from 'react'
import { FaUserGraduate } from 'react-icons/fa'

export function TeacherAvatar({
  name,
  url,
  small = false,
}: {
  name: string
  url?: string | null
  small?: boolean
}) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span className={`teacher-avatar${small ? ' small' : ''}`}>
      {url && failed !== url ? (
        <img
          src={url}
          alt={`${name}'s profile picture`}
          onError={() => setFailed(url)}
        />
      ) : (
        <FaUserGraduate aria-label="Default teacher avatar" />
      )}
    </span>
  )
}
