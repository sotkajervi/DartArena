import {
  coordinatesMatch,
  matchAndGroupPayloadsToDartThrows,
  calculateScores,
} from './autoscoring.js'
import { logger } from './logger.js'
import { compareTimestamps, timestampDiffMs } from './timestamps.js'

// Max dx/dy difference for a dart to count as one already seen on the board. Looser than matching the same
// dart across payloads (2), so a dart that moved while others were pulled out isn't taken for a new one.
// Too loose only ignores a new dart that landed right where a previous one was (as without this check)
const KNOWN_DART_TOLERANCE = 10

// Max dx/dy difference for a dart of the current state to count as still there in a later payload ("same darts
// again"). Looser than matching across payloads (2): a re-detected dart drifts a few pixels.
const SAME_DARTS_TOLERANCE = 10

/** Two real darts are rarely captured less than this apart (ms); see PayloadManager.sameDartsWindowMs */
const DEFAULT_SAME_DARTS_WINDOW_MS = 800

/**
 * coordinatesMatch is a part of PayloadHelper in Python code but it's global in JS
 */
export class PayloadHelper {
  static detectionAlreadyExistOnCam(camDetections, newDetection) {
    for (const camDetection of camDetections) {
      if (PayloadHelper.coordinatesMatch(camDetection, newDetection)) {
        return true
      }
    }
    return false
  }

  static coordinatesMatch(camDetection1, camDetection2, tolerance = 2) {
    return coordinatesMatch(camDetection1, camDetection2, tolerance)
  }

  static filterCameraDetectionInPayload(payload) {
    const camDetections = { 0: [], 1: [], 2: [], 3: [] }

    for (const detection of payload) {
      if ('Cam' in detection) {
        const camNum = detection.Cam
        if (detection.dx !== 0 && detection.dy !== 0) {
          if (!PayloadHelper.detectionAlreadyExistOnCam(camDetections[camNum], detection)) {
            camDetections[camNum].push(detection)
          }
        }
      }
    }

    return camDetections
  }

  static filterCameraDetectionFromPayload(payload) {
    if (!payload) return null

    const camDetections = { 0: [], 1: [], 2: [], 3: [] }

    for (const detection of payload) {
      if ('Cam' in detection) {
        const camNum = detection.Cam
        if (detection.dx !== 0 && detection.dy !== 0) {
          if (!PayloadHelper.detectionAlreadyExistOnCam(camDetections[camNum], detection)) {
            camDetections[camNum].push(detection)
          }
        }
      }
    }

    const result = []
    for (const values of Object.values(camDetections)) {
      for (const value of values) {
        result.push(value)
      }
    }
    return result
  }

  static sortPayloadsByTime(payloads) {
    if (!payloads.every((payload) => payload[1]?.time?.rpi_capture_finished_time)) {
      return payloads
    }
    return payloads.sort((a, b) =>
      compareTimestamps(a[1].time.rpi_capture_finished_time, b[1].time.rpi_capture_finished_time)
    )
  }

  static countDartsDetected(payload) {
    let cam0 = 0,
      cam1 = 0,
      cam2 = 0,
      cam3 = 0

    for (const item of payload) {
      if ('Cam' in item) {
        const camNum = item.Cam
        if (item.dx !== 0 || item.dy !== 0) {
          if (camNum === 0) cam0++
          else if (camNum === 1) cam1++
          else if (camNum === 2) cam2++
          else if (camNum === 3) cam3++
        }
      }
    }

    return [cam0, cam1, cam2, cam3]
  }

  // Adds the payload's darts to per-camera detections (e.g. all darts seen on the board since board reset)
  static addCameraDetections(camDetections, payload) {
    const result = { 0: [], 1: [], 2: [], 3: [], ...camDetections }
    const payloadCamDetections = PayloadHelper.filterCameraDetectionInPayload(payload)

    for (const cam of Object.keys(payloadCamDetections)) {
      const detections = [...result[cam]]
      for (const detection of payloadCamDetections[cam]) {
        if (!PayloadHelper.detectionAlreadyExistOnCam(detections, detection)) {
          detections.push(detection)
        }
      }
      result[cam] = detections
    }

    return result
  }

  /**
   * Board reset may never come (darts were removed, but board didn't recognise it) - e.g. after a manual submit.
   * Next turn's first dart is then a payload with one dart, where none of the darts seen since the reset were.
   * A dart at one of those positions may still be in the board (e.g. the last one while pulling out darts).
   */
  static isFirstDartWithoutBoardReset(payload, boardDetections, tolerance = KNOWN_DART_TOLERANCE) {
    const camDetections = PayloadHelper.filterCameraDetectionInPayload(payload)
    const maxDetectionsOnCam = Math.max(
      ...Object.values(camDetections).map((detections) => detections.length)
    )
    if (maxDetectionsOnCam !== 1) {
      return false
    }

    for (const cam of Object.keys(camDetections)) {
      for (const detection of camDetections[cam]) {
        const isKnownDart = (boardDetections?.[cam] ?? []).some(
          (known) =>
            Math.abs(known.dx - detection.dx) <= tolerance &&
            Math.abs(known.dy - detection.dy) <= tolerance
        )
        if (isKnownDart) {
          return false
        }
      }
    }

    return true
  }

  /**
   * Same darts again: a later payload that shows no new dart, only the current state's darts seen better or again.
   * - no camera sees more darts than the state has (stateNumber), and
   * - every detection of the state is still there (within SAME_DARTS_TOLERANCE), and
   * - a camera caught up (sees more of them than in the state's payload), or the payload was captured within
   *   windowMs of the state's payload.
   * A payload captured later that shows exactly the same darts may be a new dart hidden behind earlier ones in every
   * camera, so it is left to the other rules. Payloads without capture times (older RPi code) never count as the
   * same darts again: the rule needs to know how far apart they were captured.
   */
  static isSameDartsAgain(statePayload, payload, stateNumber, windowMs) {
    const gapMs = timestampDiffMs(
      statePayload?.[1]?.time?.rpi_capture_finished_time,
      payload?.[1]?.time?.rpi_capture_finished_time
    )
    if (gapMs === null) return false

    const stateCamDetections = PayloadHelper.filterCameraDetectionInPayload(statePayload)
    const camDetections = PayloadHelper.filterCameraDetectionInPayload(payload)
    const cams = [0, 1, 2, 3]

    const maxDetectionsOnCam = Math.max(...cams.map((cam) => camDetections[cam].length))
    if (maxDetectionsOnCam > stateNumber) return false

    const stateDartsStillThere = cams.every((cam) =>
      stateCamDetections[cam].every((known) =>
        camDetections[cam].some(
          (detection) =>
            Math.abs(detection.dx - known.dx) <= SAME_DARTS_TOLERANCE &&
            Math.abs(detection.dy - known.dy) <= SAME_DARTS_TOLERANCE
        )
      )
    )
    if (!stateDartsStillThere) return false

    const cameraCaughtUp = cams.some(
      (cam) => camDetections[cam].length > stateCamDetections[cam].length
    )
    const capturedSoonAfter = windowMs > 0 && gapMs >= 0 && gapMs < windowMs

    return cameraCaughtUp || capturedSoonAfter
  }

  static checkIsPayloadResetSignal(payload) {
    const [cam0, cam1, cam2, cam3] = PayloadHelper.countDartsDetected(payload)
    const cams = [cam0, cam1, cam2, cam3]

    const zeroCams = cams.filter((c) => c === 0).length
    if (zeroCams >= 3) {
      logger.enabled && logger.log(`RESET signal - ${zeroCams} cams have 0 darts: ${cams}`)
      return true
    }

    return false
  }

  static checkIsResetSignalRegular(payloads, signal) {
    for (const payload of payloads) {
      if (
        compareTimestamps(
          payload[1].time.rpi_capture_finished_time,
          signal[1].time.rpi_capture_finished_time
        ) > 0
      ) {
        return false
      }
    }
    return true
  }

  static areCamDetectionsEqual(camDetections1, camDetections2) {
    for (let cam = 0; cam < 4; cam++) {
      const detections1 = camDetections1[cam] || []
      const detections2 = camDetections2[cam] || []

      if (detections1.length !== detections2.length) return false

      for (const obj1 of detections1) {
        if (!detections2.some((obj2) => coordinatesMatch(obj1, obj2, 2))) {
          return false
        }
      }
    }
    return true
  }

  static countTotalDetections(camDetection) {
    return Object.values(camDetection).reduce((total, detections) => total + detections.length, 0)
  }

  static countUnmatchedCoordinates(existingCamDetections, newCamDetections) {
    let unmatchedCount = 0

    for (let cam = 0; cam < 4; cam++) {
      const aggregatedExisting = existingCamDetections.flatMap((payload) => payload[cam] || [])
      const newDetections = newCamDetections[cam] || []

      for (const newDetection of newDetections) {
        if (
          !aggregatedExisting.some((existingDetection) =>
            coordinatesMatch(newDetection, existingDetection, 3)
          )
        ) {
          unmatchedCount++
        }
      }
    }

    return unmatchedCount
  }

  static countMaxDistinctDartsPerCamera(camDetections) {
    const baseScores = new Set()
    for (const detections of Object.values(camDetections)) {
      for (const detection of detections) {
        if ('base_score' in detection) {
          baseScores.add(detection.base_score)
        }
      }
    }
    return baseScores.size
  }

  static countDistinctBaseScores(camDetections) {
    const baseScores = new Set()
    for (const detections of Object.values(camDetections)) {
      for (const detection of detections) {
        if (detection.base_score !== undefined && detection.base_score !== null) {
          baseScores.add(detection.base_score)
        }
      }
    }
    return baseScores.size
  }
}

/**
 * Sorts the payloads of one board into the states of the three darts (state N = payload with N darts).
 * Port of the Python PayloadManager.
 *
 * Use an instance per board (`new PayloadManager()`), or the static members, which share one
 * instance (the older API: `PayloadManager.addPayload(payload)`).
 */
export class PayloadManager {
  resetStatePayload = []
  states = { 1: null, 2: null, 3: null }
  payloads = []
  lastResetTime = null
  /**
   * Two real darts are rarely captured less than this apart (ms), while the same darts re-detected usually are.
   * Within it of the current state's first payload, a payload never starts the next dart (isTooSoonForNextDart), and a
   * payload showing only the state's darts updates it (PayloadHelper.isSameDartsAgain). 0 turns the time part off; a
   * camera catching up still counts. Applies only to payloads with capture times.
   */
  sameDartsWindowMs = DEFAULT_SAME_DARTS_WINDOW_MS
  /** The "same darts again" rule (not in the Python notebook); off gives the notebook's results. */
  sameDartsAgainEnabled = true

  /**
   * Next dart too soon: a payload captured less than sameDartsWindowMs after the current state started can't be the
   * next dart, whatever the cameras count (one camera double-detecting a dart, or catching up, would otherwise start
   * it); it is the latest version of the current state instead. Only payloads with capture times; part of the "same
   * darts again" rules (sameDartsAgainEnabled).
   */
  isTooSoonForNextDart(stateStartedAt, payload) {
    if (!this.sameDartsAgainEnabled || this.sameDartsWindowMs <= 0) return false
    const gapMs = timestampDiffMs(stateStartedAt, payload?.[1]?.time?.rpi_capture_finished_time)
    return gapMs !== null && gapMs >= 0 && gapMs < this.sameDartsWindowMs
  }

  addPayload(payload) {
    if (
      this.lastResetTime !== null &&
      compareTimestamps(payload[1].time.rpi_capture_finished_time, this.lastResetTime) < 0
    ) {
      return
    }

    if (PayloadHelper.checkIsPayloadResetSignal(payload)) {
      if (PayloadHelper.checkIsResetSignalRegular(this.payloads, payload)) {
        this.lastResetTime = payload[1].time.rpi_capture_finished_time
        this.reset(payload)
      }
      return
    }

    this.payloads.push(payload)
    this.payloads = PayloadHelper.sortPayloadsByTime(this.payloads)
    this.processPayloads()
  }

  calculate() {
    const state1 = PayloadHelper.filterCameraDetectionFromPayload(this.states[1])
    const state2 = PayloadHelper.filterCameraDetectionFromPayload(this.states[2])
    const state3 = PayloadHelper.filterCameraDetectionFromPayload(this.states[3])

    logger.enabled &&
      logger.log(`22 PayloadManager.reset_state_payload: ${this.resetStatePayload} `)

    const dartsScore = matchAndGroupPayloadsToDartThrows(
      state1,
      state2,
      state3,
      this.resetStatePayload
    )
    logger.enabled && logger.log('dartsScore:')

    const [dart1Score, dart2Score, dart3Score] = calculateScores(dartsScore)

    logger.enabled && logger.log('dart1Score:', dart1Score)
    logger.enabled && logger.log('dart2Score:', dart2Score)
    logger.enabled && logger.log('dart3Score:', dart3Score)

    return dart1Score + dart2Score + dart3Score
  }

  filterCameraDetectionFromAllPayloads() {
    const state1 = PayloadHelper.filterCameraDetectionFromPayload(this.states[1])
    const state2 = PayloadHelper.filterCameraDetectionFromPayload(this.states[2])
    const state3 = PayloadHelper.filterCameraDetectionFromPayload(this.states[3])

    return { 1: state1, 2: state2, 3: state3 }
  }

  reset(payload = null) {
    this.states = { 1: null, 2: null, 3: null }
    this.payloads = []
    if (payload) {
      logger.enabled && logger.log(`RESET STATE : ${JSON.stringify(payload)}`)
    }
    this.resetStatePayload = payload ?? []
  }

  processPayloads() {
    this.states = { 1: null, 2: null, 3: null }

    const tempPayloadsCount = 4
    let highestFilledState = 0
    // Capture time of the payload that started the highest state (overwriting it doesn't move it).
    let highestStateStartedAt = null
    let numberOfTwoDartsDetected = 0
    let ignorePayloadsUntilNextReset = false

    for (const payload of this.payloads) {
      if (ignorePayloadsUntilNextReset) {
        logger.enabled &&
          logger.log('Stopping processing payloads since latest once had less points that state 3')
        break
      }

      if (this.payloads.length >= tempPayloadsCount) {
        logger.enabled && logger.log('payload')
        logger.enabled && logger.log(payload)
      }

      const camDetections = PayloadHelper.filterCameraDetectionInPayload(payload)

      let detectedState = Math.min(
        3,
        Math.max(...Object.values(camDetections).map((camDetection) => camDetection.length))
      )
      if (this.payloads.length >= tempPayloadsCount) {
        logger.enabled && logger.log('initial_detected_state')
        logger.enabled && logger.log(detectedState)
      }

      if (highestFilledState > 0) {
        const highestFilledPayload = this.states[highestFilledState]
        const highestFilledCamDetections =
          PayloadHelper.filterCameraDetectionInPayload(highestFilledPayload)
        logger.enabled && logger.log('Start checking if paypoads are equal')

        if (PayloadHelper.areCamDetectionsEqual(highestFilledCamDetections, camDetections)) {
          logger.enabled &&
            logger.log(
              `Payloads ARE EQUAL (${highestFilledPayload[0]['id']}, ${payload[0]['id']}) - overwriting`
            )
          this.states[highestFilledState] = payload
          continue
        }
      }

      if (
        this.sameDartsAgainEnabled &&
        highestFilledState > 0 &&
        PayloadHelper.isSameDartsAgain(
          this.states[highestFilledState],
          payload,
          highestFilledState,
          this.sameDartsWindowMs
        )
      ) {
        logger.enabled &&
          logger.log(
            `Same darts again (${this.states[highestFilledState][0]['id']}, ${payload[0]['id']}) - overwriting state ${highestFilledState}`
          )
        this.states[highestFilledState] = payload
        continue
      }

      if (detectedState > highestFilledState + 1) {
        detectedState = highestFilledState + 1
      }

      if (this.payloads.length >= tempPayloadsCount) {
        logger.enabled && logger.log('detected_state')
        logger.enabled && logger.log(detectedState)
      }

      if (detectedState === 2) {
        const state2Payload = this.states[2]
        if (state2Payload !== null) {
          const state2CamDetections = PayloadHelper.filterCameraDetectionInPayload(state2Payload)

          if (!PayloadHelper.areCamDetectionsEqual(state2CamDetections, camDetections)) {
            const state1Payload = this.states[1]
            const state1CamDetections = PayloadHelper.filterCameraDetectionInPayload(state1Payload)
            const existingCamDetections = [state1CamDetections, state2CamDetections]
            const numberOfUnmatchedTips = PayloadHelper.countUnmatchedCoordinates(
              existingCamDetections,
              camDetections
            )
            logger.enabled &&
              logger.log(
                `PayloadManager.resetStatePayload = ${JSON.stringify(this.resetStatePayload)}`
              )

            const dartGroups = matchAndGroupPayloadsToDartThrows(
              state1Payload,
              state2Payload,
              payload,
              this.resetStatePayload
            )

            const numberOfUnmatchedTipsFromState1 = PayloadHelper.countUnmatchedCoordinates(
              [state1CamDetections],
              camDetections
            )

            if (this.payloads.length >= tempPayloadsCount) {
              logger.enabled &&
                logger.log(`UNMATCHED TIPS COUNT from current State 2: ${numberOfUnmatchedTips};`)
              logger.enabled &&
                logger.log(`UNMATCHED TIPS COUNT FROM 1: ${numberOfUnmatchedTipsFromState1};`)
              logger.enabled && logger.log(`Payloads are not equal 0:${numberOfTwoDartsDetected}`)
              logger.enabled && logger.log(PayloadHelper.countDistinctBaseScores(camDetections))
              logger.enabled && logger.log(`GROUPSSS`)
              logger.enabled && logger.log(dartGroups['1'])
              logger.enabled && logger.log(dartGroups['2'])
              logger.enabled && logger.log(dartGroups['3'])
            }

            const payload1DistinctBaseScores =
              PayloadHelper.countDistinctBaseScores(state1CamDetections)
            const minNumberOfDistinctBaseScores = payload1DistinctBaseScores < 2 ? 3 : 4
            logger.enabled &&
              logger.log(`min_number_of_distinct_base_scores:${minNumberOfDistinctBaseScores}`)

            if (
              numberOfTwoDartsDetected >= 2 ||
              numberOfUnmatchedTips >= 3 ||
              PayloadHelper.countDistinctBaseScores(camDetections) >=
                minNumberOfDistinctBaseScores ||
              // Empty list is falsy in Python
              dartGroups['3'].length > 0
            ) {
              if (numberOfUnmatchedTipsFromState1 === numberOfUnmatchedTips) {
                logger.enabled &&
                  logger.log('New potentuial state 3 HAS NO Matches with STATE 2. Keeping STATE 2')
                // keep state 2
              } else {
                if (this.payloads.length >= tempPayloadsCount) {
                  logger.enabled &&
                    logger.log(`Moving to state 3: state_2_cam_detections: ${state2CamDetections}`)
                }

                detectedState = 3
              }
            }
          }
        }

        numberOfTwoDartsDetected += 1
      } else if (detectedState >= 3) {
        detectedState = 3
        const currentState3Payload = this.states[3]
        if (currentState3Payload !== null) {
          const currentState3CamDetections =
            PayloadHelper.filterCameraDetectionInPayload(currentState3Payload)
          const currentState3DetectionCount = PayloadHelper.countTotalDetections(
            currentState3CamDetections
          )
          const newState3DetectionCount = PayloadHelper.countTotalDetections(camDetections)

          if (currentState3DetectionCount > newState3DetectionCount) {
            logger.enabled &&
              logger.log('NEW STATE3 Payload has less points than old one. Ignoring..')
            ignorePayloadsUntilNextReset = true
            continue
          }
        }
      }

      if (
        detectedState > highestFilledState &&
        highestFilledState > 0 &&
        this.isTooSoonForNextDart(highestStateStartedAt, payload)
      ) {
        logger.enabled &&
          logger.log(
            `Next dart too soon (${payload[0]['id']}) - overwriting state ${highestFilledState} instead of state ${detectedState}`
          )
        this.states[highestFilledState] = payload
        continue
      }

      this.states[detectedState] = payload
      if (detectedState > highestFilledState) {
        highestStateStartedAt = payload?.[1]?.time?.rpi_capture_finished_time ?? null
      }
      highestFilledState = Math.max(highestFilledState, detectedState)

      if (this.payloads.length >= tempPayloadsCount) {
        logger.enabled && logger.log('final detected_state')
        logger.enabled && logger.log(detectedState)
      }
    }
  }

  // Static API (older): one PayloadManager shared by the whole app

  static get resetStatePayload() {
    return sharedPayloadManager.resetStatePayload
  }
  static set resetStatePayload(value) {
    sharedPayloadManager.resetStatePayload = value
  }
  static get states() {
    return sharedPayloadManager.states
  }
  static set states(value) {
    sharedPayloadManager.states = value
  }
  static get payloads() {
    return sharedPayloadManager.payloads
  }
  static set payloads(value) {
    sharedPayloadManager.payloads = value
  }
  static get lastResetTime() {
    return sharedPayloadManager.lastResetTime
  }
  static set lastResetTime(value) {
    sharedPayloadManager.lastResetTime = value
  }
  static get sameDartsWindowMs() {
    return sharedPayloadManager.sameDartsWindowMs
  }
  static set sameDartsWindowMs(value) {
    sharedPayloadManager.sameDartsWindowMs = value
  }
  static get sameDartsAgainEnabled() {
    return sharedPayloadManager.sameDartsAgainEnabled
  }
  static set sameDartsAgainEnabled(value) {
    sharedPayloadManager.sameDartsAgainEnabled = value
  }

  static addPayload(payload) {
    return sharedPayloadManager.addPayload(payload)
  }
  static calculate() {
    return sharedPayloadManager.calculate()
  }
  static filterCameraDetectionFromAllPayloads() {
    return sharedPayloadManager.filterCameraDetectionFromAllPayloads()
  }
  static reset(payload = null) {
    return sharedPayloadManager.reset(payload)
  }
  static processPayloads() {
    return sharedPayloadManager.processPayloads()
  }
}

const sharedPayloadManager = new PayloadManager()
