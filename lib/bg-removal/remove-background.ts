import { RawImage, type PreTrainedModel } from '@huggingface/transformers'
import sharp from 'sharp'
import { getModel, unloadModel } from './model-loader'
import { getPrimaryOutputTensor } from './model-output'
import type { RemoveBackgroundOptions, RemoveBackgroundResult } from './types'

type LoadedModel = Awaited<ReturnType<typeof getModel>>

let inferenceTail: Promise<void> = Promise.resolve()

async function withInferenceLock<T>(run: () => Promise<T>): Promise<T> {
  const previous = inferenceTail
  let release!: () => void
  inferenceTail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    return await run()
  } finally {
    release()
  }
}

async function runSegmentation(
  orientedPng: Buffer,
  width: number,
  height: number,
  model: PreTrainedModel,
  processor: LoadedModel['processor']
) {
  const image = await RawImage.fromBlob(
    new Blob([new Uint8Array(orientedPng)], { type: 'image/png' })
  )
  const modelInputs = await processor(image)
  const sessions = (model as PreTrainedModel & {
    sessions?: { model?: { inputNames?: string[]; outputNames?: string[] } }
  }).sessions
  const inputNames = sessions?.model?.inputNames
  const outputNames = sessions?.model?.outputNames
  if (inputNames && !inputNames.includes('pixel_values') && inputNames.length === 1) {
    const inputRecord = modelInputs as Record<string, unknown>
    inputRecord[inputNames[0]] = inputRecord.pixel_values
  }
  const modelOutput = await model(modelInputs)
  const outputTensor = getPrimaryOutputTensor(modelOutput, outputNames)

  const rawData = outputTensor.data
  if (rawData instanceof Float32Array || rawData instanceof Float64Array) {
    for (let i = 0; i < rawData.length; i++) {
      const value = rawData[i]
      if (value < 0) rawData[i] = 0
      else if (value > 1) rawData[i] = 1
    }
  }

  let mask = RawImage.fromTensor(outputTensor.mul(255).to('uint8') as never)
  mask = await mask.resize(width, height)
  return mask.data
}

function applyMaskToAlpha(
  rgba: Buffer,
  maskData: Uint8Array | Uint8ClampedArray,
  pixelCount: number
) {
  const composited = Buffer.from(rgba)
  const count = Math.min(pixelCount, maskData.length)
  for (let i = 0; i < count; i++) {
    const alphaOffset = i * 4 + 3
    composited[alphaOffset] = Math.round((composited[alphaOffset] * maskData[i]) / 255)
  }
  return composited
}

export async function removeBackground(
  input: Buffer | Uint8Array,
  options: RemoveBackgroundOptions = {}
): Promise<RemoveBackgroundResult> {
  const bg = options.bg ?? 'transparent'
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input)

  const oriented = sharp(buffer).rotate()
  const [{ data: rgba, info }, orientedPng] = await Promise.all([
    oriented.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    oriented.clone().png({ compressionLevel: 0 }).toBuffer(),
  ])

  const { width, height } = info
  const maskData = await withInferenceLock(async () => {
    const { model, processor } = await getModel(options.weight)
    try {
      return await runSegmentation(orientedPng, width, height, model, processor)
    } finally {
      await unloadModel()
    }
  })
  const composited = applyMaskToAlpha(rgba, maskData, width * height)

  const base = sharp(composited, { raw: { width, height, channels: 4 } })
  const png =
    bg === 'transparent'
      ? await base.png().toBuffer()
      : await base.flatten({ background: bg }).png().toBuffer()

  return { png, width, height }
}
