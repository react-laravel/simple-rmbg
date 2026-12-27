export {
  DEFAULT_MODEL_WEIGHT,
  getAvailableLocalWeights,
  getDefaultModelWeight,
  getModelRuntimeInfo,
  isModelWeight,
} from './bg-removal/model-loader'
export { removeBackground } from './bg-removal/remove-background'
export type {
  BackgroundOption,
  ModelWeight,
  RemoveBackgroundOptions,
  RemoveBackgroundResult,
} from './bg-removal/types'
