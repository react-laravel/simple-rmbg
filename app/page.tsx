'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Dropzone, { validateImageFile } from '@/components/Dropzone'
import ResultView from '@/components/ResultView'

type Bg = 'transparent' | 'white'
type ModelWeight = 'q4' | 'fp32'

interface RuntimeStatus {
  defaultWeight?: ModelWeight
  availableWeights?: ModelWeight[]
  localOnly?: boolean
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null)
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [bg, setBg] = useState<Bg>('transparent')
  const [weight, setWeight] = useState<ModelWeight>('q4')
  const [availableWeights, setAvailableWeights] = useState<ModelWeight[] | null>(null)
  const [localOnly, setLocalOnly] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const weightTouchedRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/remove-bg', { signal: controller.signal })
      .then((res) => res.json().catch(() => null))
      .then((data: { runtime?: RuntimeStatus } | null) => {
        const runtime = data?.runtime
        if (!runtime) return
        if (Array.isArray(runtime.availableWeights)) {
          setAvailableWeights(runtime.availableWeights)
        }
        setLocalOnly(Boolean(runtime.localOnly))
        if (
          !weightTouchedRef.current &&
          (runtime.defaultWeight === 'q4' || runtime.defaultWeight === 'fp32')
        ) {
          setWeight(runtime.defaultWeight)
        }
      })
      .catch(() => {
        // 忽略启动检测中断或网络异常
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    return () => {
      if (originalUrl) URL.revokeObjectURL(originalUrl)
    }
  }, [originalUrl])

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl)
    }
  }, [resultUrl])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const process = useCallback(async (target: File, background: Bg, modelWeight: ModelWeight) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    setError(null)
    setResultUrl(null)

    try {
      const form = new FormData()
      form.append('image', target)
      form.append('bg', background)
      form.append('weight', modelWeight)

      const res = await fetch('/api/remove-bg', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error ?? `请求失败：HTTP ${res.status}`)
      }

      const blob = await res.blob()
      if (controller.signal.aborted) return
      setResultUrl(URL.createObjectURL(blob))
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return
      }
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (abortRef.current === controller) {
        setLoading(false)
      }
    }
  }, [])

  const handleFile = useCallback(
    (f: File) => {
      const validationError = validateImageFile(f)
      if (validationError) {
        setError(validationError)
        return
      }
      setFile(f)
      setOriginalUrl(URL.createObjectURL(f))
      void process(f, bg, weight)
    },
    [bg, process, weight]
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (loading) return
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const pastedFile = item.getAsFile()
          if (pastedFile) {
            e.preventDefault()
            handleFile(pastedFile)
            return
          }
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [handleFile, loading])

  const handleBgChange = useCallback(
    (next: Bg) => {
      setBg(next)
      if (file) void process(file, next, weight)
    },
    [file, process, weight]
  )

  const handleWeightChange = useCallback(
    (next: ModelWeight) => {
      weightTouchedRef.current = true
      setWeight(next)
      if (file) void process(file, bg, next)
    },
    [bg, file, process]
  )

  const reset = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setFile(null)
    setOriginalUrl(null)
    setResultUrl(null)
    setError(null)
  }, [])

  const downloadDisabled = !resultUrl || loading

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
            const isLocallyReady = availableWeights ? availableWeights.includes(item.id) : null
            const unavailable = Boolean(localOnly && isLocallyReady === false)
            const statusText =
              isLocallyReady === null
                ? item.hint
                : isLocallyReady
                  ? `${item.hint} · 本地就绪`
                  : localOnly
                    ? `${item.hint} · 未安装`
                    : `${item.hint} · 需下载`
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={loading || unavailable}
                onClick={() => handleWeightChange(item.id)}
                className={`rounded-lg px-3 py-2.5 text-left transition-all duration-200 disabled:opacity-50 ${
                  active
                    ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm ring-1 ring-[var(--line)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="mt-0.5 block text-[11px] opacity-70">{statusText}</span>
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
              aria-disabled={downloadDisabled}
              tabIndex={downloadDisabled ? -1 : undefined}
              className={`inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-all hover:bg-[var(--accent-ink)] ${
                downloadDisabled ? 'pointer-events-none opacity-40' : 'shadow-[0_10px_24px_rgba(31,107,79,0.25)]'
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
