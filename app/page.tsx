'use client'

import { useCallback, useEffect, useState } from 'react'
import Dropzone from '@/components/Dropzone'
import ResultView from '@/components/ResultView'

type Bg = 'transparent' | 'white'
type ModelWeight = 'q4' | 'fp32'

export default function Home() {
  const [file, setFile] = useState<File | null>(null)
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [bg, setBg] = useState<Bg>('transparent')
  const [weight, setWeight] = useState<ModelWeight>('q4')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (originalUrl) URL.revokeObjectURL(originalUrl)
      if (resultUrl) URL.revokeObjectURL(resultUrl)
    }
  }, [originalUrl, resultUrl])

  const process = useCallback(async (target: File, background: Bg, modelWeight: ModelWeight) => {
    setLoading(true)
    setError(null)
    setResultUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })

    try {
      const form = new FormData()
      form.append('image', target)
      form.append('bg', background)
      form.append('weight', modelWeight)

      const res = await fetch('/api/remove-bg', { method: 'POST', body: form })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error ?? `请求失败：HTTP ${res.status}`)
      }

      const blob = await res.blob()
      setResultUrl(URL.createObjectURL(blob))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  const handleFile = useCallback(
    (f: File) => {
      setFile(f)
      setOriginalUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return URL.createObjectURL(f)
      })
      void process(f, bg, weight)
    },
    [bg, process, weight]
  )

  const handleBgChange = useCallback(
    (next: Bg) => {
      setBg(next)
      if (file) void process(file, next, weight)
    },
    [file, process, weight]
  )

  const handleWeightChange = useCallback(
    (next: ModelWeight) => {
      setWeight(next)
      if (file) void process(file, bg, next)
    },
    [bg, file, process]
  )

  const reset = useCallback(() => {
    setFile(null)
    setOriginalUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setResultUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setError(null)
  }, [])

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-10 sm:py-14">
      <header className="anim-rise mb-10 flex flex-col gap-3">
        <p className="text-xs font-medium tracking-[0.22em] text-[var(--accent)] uppercase">
          Local RMBG-2.0
        </p>
        <h1 className="font-display text-4xl leading-none tracking-tight text-[var(--ink)] sm:text-5xl">
          去背景
        </h1>
        <p className="max-w-md text-sm leading-6 text-[var(--ink-muted)]">
          上传一张图，本地模型自动抠出主体。支持拖拽、点击与粘贴。
        </p>
      </header>

      <section className="anim-rise anim-rise-delay-1 mb-6 rounded-[1.3rem] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow)] backdrop-blur-sm sm:p-5">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-[var(--ink)]">模型精度</h2>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">Q4 更省资源，FP32 精度更高</p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="模型权重"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-0)]/80 p-1"
        >
          {(
            [
              { id: 'q4', label: 'Q4', hint: '~333 MiB' },
              { id: 'fp32', label: 'FP32', hint: '~977 MiB' },
            ] as const
          ).map((item) => {
            const active = weight === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={loading}
                onClick={() => handleWeightChange(item.id)}
                className={`rounded-lg px-3 py-2.5 text-left transition-all duration-200 disabled:opacity-50 ${
                  active
                    ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm ring-1 ring-[var(--line)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="mt-0.5 block text-[11px] opacity-70">{item.hint}</span>
              </button>
            )
          })}
        </div>
      </section>

      {!originalUrl ? (
        <div className="anim-rise anim-rise-delay-2">
          <Dropzone onFile={handleFile} disabled={loading} error={error} />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <ResultView
            originalUrl={originalUrl}
            resultUrl={resultUrl}
            loading={loading}
            bg={bg}
          />

          <div className="anim-rise anim-rise-delay-2 flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="背景"
              className="flex items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1"
            >
              <button
                type="button"
                onClick={() => handleBgChange('transparent')}
                disabled={loading}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                  bg === 'transparent'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                透明
              </button>
              <button
                type="button"
                onClick={() => handleBgChange('white')}
                disabled={loading}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                  bg === 'white'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                白底
              </button>
            </div>

            <a
              href={resultUrl ?? undefined}
              download={`removed-bg-${bg}.png`}
              aria-disabled={!resultUrl || loading}
              className={`inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-all hover:bg-[var(--accent-ink)] ${
                !resultUrl || loading ? 'pointer-events-none opacity-40' : 'shadow-[0_10px_24px_rgba(31,107,79,0.25)]'
              }`}
            >
              下载 PNG
            </a>

            <button
              type="button"
              onClick={reset}
              disabled={loading}
              className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] disabled:opacity-50"
            >
              换一张
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="anim-fade rounded-xl border border-[var(--danger)]/20 bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]"
            >
              {error}
            </p>
          )}
        </div>
      )}

      <footer className="anim-rise anim-rise-delay-3 mt-auto pt-12 text-xs text-[var(--ink-faint)]">
        首次使用会加载所选权重，之后可离线运行。
      </footer>
    </main>
  )
}
