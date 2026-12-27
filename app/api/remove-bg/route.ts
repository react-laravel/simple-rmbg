import dns from 'node:dns/promises'
import net from 'node:net'
import { NextRequest, NextResponse } from 'next/server'
import {
  getDefaultModelWeight,
  getModelRuntimeInfo,
  isModelWeight,
  removeBackground,
  type BackgroundOption,
  type ModelWeight,
} from '@/lib/bg-removal'

export const runtime = 'nodejs'
export const maxDuration = 600

const MAX_BYTES = 15 * 1024 * 1024 // 15MB
const REMOTE_FETCH_TIMEOUT_MS = 15_000
const MAX_REDIRECTS = 3
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

class HttpError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function normalizeBg(value: string | null | undefined): BackgroundOption {
  const trimmed = value?.trim()
  if (!trimmed || trimmed === 'transparent') return 'transparent'
  if (trimmed === 'white') return '#ffffff'
  if (trimmed === 'black') return '#000000'
  if (HEX_COLOR_RE.test(trimmed)) return trimmed
  throw new HttpError(`不支持的背景色: ${trimmed}，可选 transparent、white、black 或十六进制颜色（如 #ffffff）`)
}

function normalizeWeight(value: string | null | undefined): ModelWeight {
  if (!value) return getDefaultModelWeight()
  if (isModelWeight(value)) return value
  throw new HttpError(`不支持的权重: ${value}，可选 q4 或 fp32`)
}

function normalizeFormat(value: string | null | undefined): 'png' | 'json' {
  if (!value || value === 'png') return 'png'
  if (value === 'json') return 'json'
  throw new HttpError(`不支持的输出格式: ${value}，可选 png 或 json`)
}

function isSupportedImageBytes(bytes: Uint8Array): boolean {
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return true
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true
  }
  return false
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase()
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
    if (a === 169 && b === 254) return true // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a >= 224) return true // Multicast / reserved
    return false
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice('::ffff:'.length)
      return isPrivateIp(mapped)
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true // ULA
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true // Link-local
    }
    if (normalized.startsWith('ff')) return true // Multicast
    return false
  }
  return true
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new HttpError('image_url 格式无效')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError('image_url 仅支持 http 或 https 协议')
  }
  if (parsed.username || parsed.password) {
    throw new HttpError('image_url 不允许包含凭据')
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new HttpError('不允许访问本地或内网地址')
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new HttpError('不允许访问内网或保留 IP 地址')
    }
    return parsed
  }

  let addresses: { address: string }[]
  try {
    addresses = await dns.lookup(hostname, { all: true })
  } catch {
    throw new HttpError('无法解析 image_url 域名')
  }

  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new HttpError('不允许访问解析到内网或保留 IP 的地址')
  }

  return parsed
}

async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<Uint8Array> {
  if (!stream) return new Uint8Array(0)
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new HttpError('图片过大，最大 15MB', 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function fetchRemoteImage(rawUrl: string): Promise<Uint8Array> {
  let currentUrl = await assertSafePublicUrl(rawUrl)

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const res = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
    })

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) {
        throw new HttpError(`远程重定向缺少 Location: HTTP ${res.status}`)
      }
      if (redirects === MAX_REDIRECTS) {
        throw new HttpError('image_url 重定向次数过多')
      }
      currentUrl = await assertSafePublicUrl(new URL(location, currentUrl).toString())
      continue
    }

    if (!res.ok) {
      throw new HttpError(`无法获取 image_url: HTTP ${res.status}`)
    }

    const contentLength = Number(res.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
      await res.body?.cancel().catch(() => {})
      throw new HttpError('图片过大，最大 15MB', 413)
    }

    const remoteType = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    if (
      remoteType &&
      !remoteType.startsWith('image/') &&
      remoteType !== 'application/octet-stream'
    ) {
      await res.body?.cancel().catch(() => {})
      throw new HttpError(`image_url 返回的不是图片类型: ${remoteType}`)
    }

    return readStreamWithLimit(res.body, MAX_BYTES)
  }

  throw new HttpError('无法获取 image_url')
}

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

function formatServerError(err: unknown): string {
  const base = err instanceof Error ? err.message : String(err)
  const lower = base.toLowerCase()
  if (
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    (base.includes('RMBG-2.0') &&
      (lower.includes('fetch failed') || lower.includes('connect timeout')))
  ) {
    return `${base}。RMBG-2.0 为受条款保护模型：1) 在 https://huggingface.co/briaai/RMBG-2.0 登录并同意条款；2) 创建 Access Token，启动时设置 HF_TOKEN=hf_...；或 3) 在本机下载 models/RMBG-2.0（含 onnx/model_q4.onnx 和 onnx/model.onnx）上传到服务器，设置 MODEL_LOCAL_ONLY=true。部署时 models/ 不会随 git 提交。`
  }
  if (lower.includes('fetch failed') || lower.includes('connect timeout')) {
    return `${base}。模型首次下载失败，请检查网络/代理，或先手动下载模型到本地模型目录后重试。`
  }
  return base
}

/** 健康检查；可用 ?weight=q4|fp32 检查对应本地权重。 */
export async function GET(req: NextRequest) {
  try {
    const weight = normalizeWeight(new URL(req.url).searchParams.get('weight'))
    const runtime = getModelRuntimeInfo(weight)
    return NextResponse.json(
      {
        status: runtime.onnxModelExists ? 'ready' : 'error',
        model: runtime.modelId,
        runtime,
      },
      { status: runtime.onnxModelExists ? 200 : 503 }
    )
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 400
    return errorResponse(err instanceof Error ? err.message : String(err), status)
  }
}

export async function POST(req: NextRequest) {
  const url = new URL(req.url)
  const contentType = req.headers.get('content-type') ?? ''

  let bytes: Uint8Array
  let bg: BackgroundOption = 'transparent'
  let weight: ModelWeight = getDefaultModelWeight()
  let format: 'png' | 'json' = 'png'

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData()
      const file = form.get('image')
      if (!(file instanceof File)) {
        return errorResponse('缺少 image 文件字段')
      }
      if (file.type && !ALLOWED_TYPES.includes(file.type)) {
        return errorResponse(`不支持的文件类型: ${file.type}，仅支持 jpeg/png/webp`)
      }
      if (file.size === 0) {
        return errorResponse('上传的图片为空')
      }
      if (file.size > MAX_BYTES) {
        return errorResponse('图片过大，最大 15MB', 413)
      }
      bytes = new Uint8Array(await file.arrayBuffer())
      const formBg = form.get('bg')
      bg = normalizeBg(typeof formBg === 'string' ? formBg : url.searchParams.get('bg'))
      const formWeight = form.get('weight')
      weight = normalizeWeight(
        typeof formWeight === 'string' ? formWeight : url.searchParams.get('weight')
      )
      const formFormat = form.get('format')
      format = normalizeFormat(
        typeof formFormat === 'string' ? formFormat : url.searchParams.get('format')
      )
    } else if (contentType.includes('application/json')) {
      const body = (await req.json()) as {
        image_url?: string
        bg?: string
        format?: string
        weight?: string
      }
      if (!body.image_url || typeof body.image_url !== 'string') {
        return errorResponse('缺少 image_url 字段')
      }
      bg = normalizeBg(body.bg ?? url.searchParams.get('bg'))
      weight = normalizeWeight(body.weight ?? url.searchParams.get('weight'))
      format = normalizeFormat(body.format ?? url.searchParams.get('format'))
      bytes = await fetchRemoteImage(body.image_url)
    } else {
      const contentLength = Number(req.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
        return errorResponse('图片过大，最大 15MB', 413)
      }
      bg = normalizeBg(url.searchParams.get('bg'))
      weight = normalizeWeight(url.searchParams.get('weight'))
      format = normalizeFormat(url.searchParams.get('format'))
      bytes = await readStreamWithLimit(req.body, MAX_BYTES)
      if (bytes.byteLength === 0) {
        return errorResponse('请求体为空，请上传图片')
      }
    }

    if (!isSupportedImageBytes(bytes)) {
      return errorResponse('不支持的图片格式，仅支持 JPEG / PNG / WebP', 400)
    }
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status)
    }
    return errorResponse(`请求解析失败: ${err instanceof Error ? err.message : String(err)}`)
  }

  try {
    const { png, width, height } = await removeBackground(bytes, { bg, weight })

    if (format === 'json') {
      return NextResponse.json({
        width,
        height,
        format: 'png',
        data: `data:image/png;base64,${png.toString('base64')}`,
      })
    }

    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(png.length),
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return errorResponse(`处理失败: ${formatServerError(err)}`, 500)
  }
}
