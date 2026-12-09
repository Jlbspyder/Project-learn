import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FaTimes } from 'react-icons/fa'
import { IoPerson } from 'react-icons/io5'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, useSession } from '../api'
import { ErrorMessage } from './ui'

export function AccountMenu() {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function keepOpen() {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }
  function leaveMenu() {
    keepOpen()
    closeTimer.current = setTimeout(() => {
      if (dialog.current?.contains(document.activeElement)) return
      dialog.current?.close()
    }, 300)
  }
  function open(hover = false) {
    keepOpen()
    if (!dialog.current?.open) {
      if (hover) {
        // Hover must not invoke the native dialog focus/scroll behaviour.
        dialog.current?.setAttribute('open', '')
      } else dialog.current?.showModal()
    }
    positionDialog()
  }
  function positionDialog() {
    if (!dialog.current?.open || !trigger.current) return
    const viewport = window.visualViewport
    const viewportLeft = viewport?.offsetLeft ?? 0
    const viewportWidth =
      viewport?.width ?? document.documentElement.clientWidth
    dialog.current.style.width = `${Math.min(340, Math.max(0, viewportWidth - 32))}px`
    const icon = trigger.current.getBoundingClientRect()
    const width = dialog.current.getBoundingClientRect().width
    const left = Math.max(
      viewportLeft + 16,
      Math.min(
        icon.left + icon.width / 2 - width / 2,
        viewportLeft + viewportWidth - width - 16,
      ),
    )
    dialog.current.style.left = `${left + window.scrollX}px`
    dialog.current.style.setProperty(
      '--account-arrow-left',
      `${Math.max(14, Math.min(icon.left + icon.width / 2 - left, width - 14))}px`,
    )
    const person = trigger.current.querySelector('svg')?.getBoundingClientRect()
    const top = Math.max((person?.bottom ?? icon.bottom) + 7, icon.bottom)
    dialog.current.style.maxHeight = `${Math.max(0, window.innerHeight - top - 16)}px`
    dialog.current.style.top = `${top + window.scrollY}px`
  }
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const target = event.target as Node
      if (
        !dialog.current?.contains(target) &&
        !trigger.current?.contains(target)
      )
        dialog.current?.close()
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && dialog.current?.open) {
        dialog.current.close()
        trigger.current?.focus()
      }
    }
    window.addEventListener('resize', positionDialog)
    window.visualViewport?.addEventListener('resize', positionDialog)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('resize', positionDialog)
      window.visualViewport?.removeEventListener('resize', positionDialog)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
      if (closeTimer.current) clearTimeout(closeTimer.current)
    }
  }, [])
  const { session, setSession } = useSession()
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  function close() {
    keepOpen()
    dialog.current?.close()
  }
  return (
    <div className="account-control">
      <button
        className="account-icon"
        aria-label="Open account menu"
        aria-haspopup="dialog"
        ref={trigger}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') open(true)
        }}
        onPointerLeave={leaveMenu}
        onClick={() => open()}
      >
        <IoPerson className="profile" aria-hidden="true" />
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className="account-dialog"
          aria-labelledby="account-heading"
          onPointerEnter={keepOpen}
          onPointerLeave={leaveMenu}
          onClick={(event) => {
            if (event.target === event.currentTarget) close()
          }}
        >
          <div className="account-panel">
            <button
              className="account-close"
              aria-label="Close account menu"
              onClick={close}
            >
              <FaTimes aria-hidden="true" />
            </button>
            <h2 id="account-heading">
              {session && !session.user.isGuest
                ? `Hello, ${session.user.displayName}`
                : 'Welcome to Learn'}
            </h2>
            {(!session || session.user.isGuest) && (
              <div className="account-links">
                <Link to="/login" onClick={close}>
                  Sign in
                </Link>
                <Link to="/register" onClick={close}>
                  Create an account
                </Link>
              </div>
            )}
            {session && (
              <>
                <Link
                  to={session.user.role === 'TEACHER' ? '/teacher' : '/pupil'}
                  onClick={close}
                >
                  My dashboard
                </Link>
                <button
                  className="account-text"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await api('/auth/logout', 'POST')
                      for (const key of Object.keys(sessionStorage))
                        if (key.startsWith(`learn:unsaved:${session.user.id}:`))
                          sessionStorage.removeItem(key)
                      cache.clear()
                      setSession(null)
                      close()
                      navigate('/')
                    } catch (e) {
                      setError(e)
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  {session.user.isGuest ? 'Leave workspace' : 'Sign out'}
                </button>
              </>
            )}
            <ErrorMessage error={error} />
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  )
}
