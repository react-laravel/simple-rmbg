'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

interface DropzoneProps {
  onFile: (file: File) => void
  disabled?: boolean
  error?: string | null
}

const ACCEPT = 'image/jpeg,image/png,image/webp'
const ACCEPT_SET = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_BYTES = 15 * 1024 * 1024

function validateFile(file: File): string | null {
  if (file.type && !ACCEPT_SET.has(file.type)) {
    return '仅支持 JPEG / PNG / WebP'
  }
  if (file.size > MAX_BYTES) {
    return '图片过大，最大 15MB'
  }
  return null
}

export default function Dropzone({ onFile, disabled, error }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const takeFile = useCallback(
    (file: File | undefined | null) => {
      if (!file || disabled) return
      const msg = validateFile(file)
      if (msg) {
        setLocalError(msg)
        return
      }
      setLocalError(null)
      onFile(file)
    },
    [disabled, onFile]
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (disabled) return
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            takeFile(file)
            return
          }
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [disabled, takeFile])

  const shownError = localError ?? error

  return (
    <div className="flex flex-col gap-3">
      <div
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        aria-label="上传图片"
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
            e.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          takeFile(e.dataTransfer.files?.[0])
        }}
        className={`group relative flex w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[1.4rem] border border-dashed px-6 py-16 text-center transition-all duration-300 ${
          dragging
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] scale-[1.01] shadow-[var(--shadow)]'
            : 'border-[var(--line-strong)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--surface-solid)]'
        } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <span
          className={`pointer-events-none absolute h-28 w-28 rounded-full bg-[var(--accent)]/10 blur-2xl transition-opacity duration-500 ${
            dragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-70'
          }`}
          style={{ animation: dragging ? 'soft-pulse 1.4s ease-in-out infinite' : undefined }}
        />

        <span
          className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border transition-transform duration-300 ${
            dragging
              ? 'scale-110 border-[var(--accent)] bg-[var(--surface-solid)] text-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--surface-solid)] text-[var(--ink-muted)] group-hover:-translate-y-0.5'
          }`}
        >
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
            />
          </svg>
        </span>

        <p className="relative text-base font-medium text-[var(--ink)]">
          {dragging ? '松开即可上传' : '拖入图片，或点击选择'}
        </p>
        <p className="relative mt-2 text-sm text-[var(--ink-muted)]">
          JPEG / PNG / WebP · 最大 15MB · 也可粘贴
        </p>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          disabled={disabled}
          onChange={(e) => {
            takeFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>

      {shownError && (
        <p
          role="alert"
          className="anim-fade rounded-xl border border-[var(--danger)]/20 bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]"
        >
          {shownError}
        </p>
      )}
    </div>
  )
}
