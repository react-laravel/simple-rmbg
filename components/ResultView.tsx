'use client'

import { useEffect, useState } from 'react'

interface ResultViewProps {
  originalUrl: string
  resultUrl: string | null
  loading: boolean
  bg: 'transparent' | 'white'
}

export default function ResultView({ originalUrl, resultUrl, loading, bg }: ResultViewProps) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!loading) {
      setElapsed(0)
      return
    }
    const started = Date.now()
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 100) / 10)
    }, 100)
    return () => window.clearInterval(id)
  }, [loading])

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <figure className="anim-rise flex flex-col gap-2">
        <figcaption className="flex items-center justify-between text-xs font-medium tracking-wide text-[var(--ink-muted)] uppercase">
          <span>原图</span>
        </figcaption>
        <div className="flex aspect-square items-center justify-center overflow-hidden rounded-[1.2rem] border border-[var(--line)] bg-[var(--surface-solid)] shadow-[var(--shadow)]">
          <img src={originalUrl} alt="原图" className="max-h-full max-w-full object-contain" />
        </div>
      </figure>

      <figure className="anim-rise anim-rise-delay-1 flex flex-col gap-2">
        <figcaption className="flex items-center justify-between text-xs font-medium tracking-wide text-[var(--ink-muted)] uppercase">
          <span>结果</span>
          {loading && <span className="normal-case tabular-nums">{elapsed.toFixed(1)}s</span>}
        </figcaption>
        <div
          className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-[1.2rem] border border-[var(--line)] shadow-[var(--shadow)] ${
            bg === 'white' ? 'bg-white' : 'checkerboard'
          }`}
        >
          {loading && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--surface)]/70 backdrop-blur-[2px]">
              <div className="loading-scan" />
              <span className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--accent-soft)]">
                <span className="shimmer-bar block h-full w-full rounded-full" />
              </span>
              <span className="text-sm text-[var(--ink-muted)]">正在去背景…</span>
            </div>
          )}

          {resultUrl ? (
            <img
              key={resultUrl}
              src={resultUrl}
              alt="去背景结果"
              className="anim-fade max-h-full max-w-full object-contain"
            />
          ) : (
            !loading && (
              <span className="text-sm text-[var(--ink-faint)]">结果将显示在这里</span>
            )
          )}
        </div>
      </figure>
    </div>
  )
}
