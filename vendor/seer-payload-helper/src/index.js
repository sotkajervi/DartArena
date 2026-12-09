// Main API: one board, its payloads in, the darts of the current turn out
export { AutoscoringBoard } from './board.js'
export { parsePayload, compareTimestamps } from './timestamps.js'
export { setLogger } from './logger.js'

// Lower-level API (ports of the Python code), used by AutoscoringBoard
export {
  scoringOptions,
  getAutoscoringResult,
  coordinatesMatch,
  matchAndGroupPayloadsToDartThrows,
  calculateScores,
} from './autoscoring.js'
export { PayloadManager, PayloadHelper } from './payloadManager.js'
export { hasFinishedOnDoubleOrBullseye } from './dartsCounter.js'
