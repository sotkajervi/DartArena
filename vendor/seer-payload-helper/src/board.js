import { getAutoscoringResult } from './autoscoring.js'
import { PayloadHelper, PayloadManager } from './payloadManager.js'
import { compareTimestamps } from './timestamps.js'

const captureTime = (payload) => payload[1].time.rpi_capture_finished_time

/** Payloads that took longer than this to arrive are too old, by default */
const DEFAULT_MAX_DELAY_MS = 5000

/**
 * One autoscoring board: give it the board's payloads, read the darts of the current turn.
 *
 * The board only knows payloads. Your app decides which ones belong to the turn: add those with
 * `addPayload`, and pass the others (opponent's turn, darts being pulled out...) to `ignorePayload`.
 *
 * Options: `maxDelayMs` - payloads that took longer to arrive are too old (default 5000, `null` = no
 * limit). `sameDartsWindowMs` - a payload captured within this of the current dart's payload that shows only its
 * darts updates that dart instead of starting the next one (default 800, see PayloadManager.sameDartsWindowMs).
 */
export class AutoscoringBoard {
  constructor({ maxDelayMs = DEFAULT_MAX_DELAY_MS, sameDartsWindowMs } = {}) {
    this.maxDelayMs = maxDelayMs
    this.payloadManager = new PayloadManager()
    if (sameDartsWindowMs !== undefined) this.payloadManager.sameDartsWindowMs = sameDartsWindowMs
    // Every dart seen since the last reset, also in ignored payloads
    this.dartsOnBoard = null
    this.ignoredPayloads = []
    // Turn of the current payloads, scored when it's first read
    this.cachedTurn = null
  }

  /** Capture time of the last reset; payloads captured before it are outdated */
  get lastResetTime() {
    return this.payloadManager.lastResetTime
  }

  /** The payload is a board reset: the darts were pulled out (3+ cameras see no darts) */
  isReset(payload) {
    return (
      PayloadHelper.checkIsPayloadResetSignal(payload) &&
      PayloadHelper.checkIsResetSignalRegular(this.payloadManager.payloads, payload)
    )
  }

  /** The payload was captured before the last reset */
  isOutdated(payload) {
    const { lastResetTime } = this.payloadManager
    return lastResetTime !== null && compareTimestamps(captureTime(payload), lastResetTime) < 0
  }

  /**
   * The payload took longer than `maxDelayMs` to arrive (`rpi_to_api_duration`). `addPayload` still
   * handles a reset that is too old: the darts were pulled out either way.
   */
  isTooOld(payload) {
    // No duration (e.g. older payloads): not too old
    const durationNs = Number(payload[1]?.time?.rpi_to_api_duration)
    return this.maxDelayMs != null && durationNs / 1e6 > this.maxDelayMs
  }

  /**
   * Adds a payload of the current turn. Returns what happened:
   * - `{ type: 'reset', endedTurn }` - board reset, `endedTurn` is the turn that just ended
   * - `{ type: 'update', turn }` - the turn's darts so far
   * - `{ type: 'outdated' }` - captured before the last reset (or a reset older than the turn), ignored
   * - `{ type: 'tooOld' }` - took longer than `maxDelayMs` to arrive: its darts count as on the board,
   *   but not for the turn
   */
  addPayload(payload) {
    if (PayloadHelper.checkIsPayloadResetSignal(payload)) {
      return this.isReset(payload) && !this.isOutdated(payload)
        ? this.reset(payload)
        : { type: 'outdated' }
    }

    if (this.isOutdated(payload)) {
      return { type: 'outdated' }
    }

    if (this.isTooOld(payload)) {
      this.ignorePayload(payload, { carryOver: false })
      return { type: 'tooOld' }
    }

    this.addToTurn(payload)
    return { type: 'update', turn: this.getTurn() }
  }

  /**
   * Remembers a payload your app doesn't count (e.g. opponent's turn, hand detected, darts being
   * pulled out). Its darts still count as on the board, and if a reset arrives late, ignored payloads
   * that came after it are added to the new turn. `carryOver: false` keeps it out of the new turn
   * (e.g. a payload that is too old, or one seen while the darts are being pulled out).
   */
  ignorePayload(payload, { carryOver = true } = {}) {
    this.rememberDarts(payload)
    if (carryOver) {
      this.ignoredPayloads.push(payload)
    }
  }

  /**
   * Ends the turn with a board reset. `addPayload` calls it for reset payloads; call it yourself to
   * end a turn on another payload. The payload is kept as the empty board, later darts are compared
   * against it. Returns `{ type: 'reset', endedTurn }`.
   */
  reset(payload) {
    const endedTurn = this.getTurn()
    const ignoredPayloads = this.ignoredPayloads

    this.startNewTurn(captureTime(payload), payload)

    // Reset came late: payloads ignored after it belong to the new turn
    const resetChangeTime = payload[1].time.rpi_change_time
    for (const ignoredPayload of ignoredPayloads) {
      const changeTime = ignoredPayload[1].time.rpi_change_time
      if (
        changeTime != null &&
        resetChangeTime != null &&
        compareTimestamps(changeTime, resetChangeTime) > 0
      ) {
        this.addToTurn(ignoredPayload)
      }
    }

    return { type: 'reset', endedTurn }
  }

  /**
   * The board shows one new dart, none of the darts seen since the last reset: the board missed the
   * reset (e.g. while you waited for it after a manual submit) and the next turn has started.
   */
  isNewTurnWithoutReset(payload) {
    return PayloadHelper.isFirstDartWithoutBoardReset(payload, this.dartsOnBoard)
  }

  /**
   * Starts a new turn with this payload's dart, without a reset (see `isNewTurnWithoutReset`).
   * Older payloads become outdated. Returns `{ type: 'update', turn }`.
   */
  startTurnWithoutReset(payload) {
    // No empty board: the dart would become part of it and stay unscored
    this.startNewTurn(captureTime(payload), null)
    this.addToTurn(payload)
    return { type: 'update', turn: this.getTurn() }
  }

  /** The darts of the current turn */
  getTurn() {
    if (!this.cachedTurn) {
      this.cachedTurn = scoreTurn(this.payloadManager)
    }
    return this.cachedTurn
  }

  /**
   * Forgets everything, e.g. when a new game starts. `keepLastReset: true` keeps the last reset time,
   * so payloads captured before it stay outdated (e.g. when the board's screen changes mid-game).
   */
  clear({ keepLastReset = false } = {}) {
    this.startNewTurn(keepLastReset ? this.lastResetTime : null, null)
  }

  // Internal

  startNewTurn(resetTime, emptyBoardPayload) {
    this.payloadManager.lastResetTime = resetTime
    this.payloadManager.reset(emptyBoardPayload)
    this.dartsOnBoard = null
    this.ignoredPayloads = []
    this.cachedTurn = null
  }

  addToTurn(payload) {
    this.rememberDarts(payload)
    this.payloadManager.addPayload(payload)
    this.cachedTurn = null
  }

  rememberDarts(payload) {
    this.dartsOnBoard = PayloadHelper.addCameraDetections(this.dartsOnBoard, payload)
  }
}

function scoreTurn(payloadManager) {
  const states = payloadManager.filterCameraDetectionFromAllPayloads()
  const { throwsData, totalScore, hasFinishedOnDouble } = getAutoscoringResult({
    dart1Payload: states[1],
    dart2Payload: states[2],
    dart3Payload: states[3],
    resetStatePayload: payloadManager.resetStatePayload,
  })

  const darts = [throwsData.score1, throwsData.score2, throwsData.score3].map((dart, index) => {
    const payload = payloadManager.states[index + 1]
    return {
      // score is 0 both for a missed dart and for no dart
      detected: payload !== null,
      score: dart.score,
      baseScore: dart.baseScore,
      multiplier: dart.multiplier,
      coordinates: dart.coordinates,
      payload,
    }
  })

  return {
    darts,
    dartsDetected: darts.filter((dart) => dart.detected).length,
    totalScore,
    finishedOnDouble: hasFinishedOnDouble === true,
  }
}
