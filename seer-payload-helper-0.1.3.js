/* SEER Payload Helper 0.1.3, upstream commit 4256da00aa0bafa38241a83f5cb6935450c7e533. Module wrappers only; no algorithm changes. */
(function(){"use strict";const M=Object.create(null);
M.logger=(function(){
// Debug logs, off by default. Calls are written as `logger.enabled && logger.log(...)`,
// so log messages aren't even built while logs are off.
const logger = {
  enabled: false,
  log: () => {},
}

/**
 * Turns debug logs on with a log function (e.g. console.log), or off with null.
 */
const setLogger = (log) => {
  logger.enabled = typeof log === 'function'
  logger.log = logger.enabled ? log : () => {}
}

return {logger,setLogger};})();
M.timestamps=(function(){
/**
 * Payload timestamps (e.g. time.rpi_capture_finished_time) are nanoseconds - more than JS numbers
 * hold exactly (about 256 ns steps). Numbers work, but payloads closer than that look equal.
 * To keep them exact, parse payloads with parsePayload, which keeps them as strings.
 */

// Timestamp as number, BigInt or digit string. JS compares BigInt with number exactly.
const toComparable = (timestamp) => (typeof timestamp === 'string' ? BigInt(timestamp) : timestamp)

/**
 * Compares two timestamps (number, BigInt or digit string): -1, 0 or 1
 */
const compareTimestamps = (a, b) => {
  const x = toComparable(a)
  const y = toComparable(b)
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * Milliseconds from one timestamp to another (number, BigInt or digit string, in nanoseconds); null when either is
 * missing. Computed with BigInt, so nanosecond strings stay exact.
 */
const timestampDiffMs = (from, to) => {
  if (from === null || from === undefined || to === null || to === undefined) return null
  const toBigInt = (t) => (typeof t === 'bigint' ? t : BigInt(typeof t === 'number' ? Math.round(t) : t))
  return Number(toBigInt(to) - toBigInt(from)) / 1e6
}

/**
 * JSON.parse that keeps integers with 16+ digits exact, as strings (e.g. nanosecond timestamps).
 */
const parsePayload = (text) => {
  let result = ''
  let i = 0
  let inString = false

  while (i < text.length) {
    const char = text[i]

    if (inString) {
      if (char === '\\') {
        result += char + text[i + 1]
        i += 2
        continue
      }
      if (char === '"') inString = false
      result += char
      i++
      continue
    }

    if (char === '"') {
      inString = true
      result += char
      i++
      continue
    }

    if (char === '-' || (char >= '0' && char <= '9')) {
      let end = i + 1
      while (end < text.length && /[0-9.eE+-]/.test(text[end])) end++
      const number = text.slice(i, end)
      result += /^-?\d{16,}$/.test(number) ? `"${number}"` : number
      i = end
      continue
    }

    result += char
    i++
  }

  return JSON.parse(result)
}

return {compareTimestamps,timestampDiffMs,parsePayload};})();
M.dartsCounter=(function(){
// dart = [score, base_score, multiplier]
// Used for Payload manager / autoscoring calculation
const hasFinishedOnDoubleOrBullseye = (dart1, dart2, dart3) => {
  if (dart3[0] !== 0 && dart3[2] !== 0) {
    if (dart3[0] === 50 || dart3[2] === 2) {
      return true
    } else {
      return false
    }
  }

  if (dart2[0] !== 0 && dart2[2] !== 0) {
    if (dart2[0] === 50 || dart2[2] === 2) {
      return true
    } else {
      return false
    }
  }

  if (dart1[0] !== 0 && dart1[2] !== 0) {
    if (dart1[0] === 50 || dart1[2] === 2) {
      return true
    } else {
      return false
    }
  }
}

return {hasFinishedOnDoubleOrBullseye};})();
M.autoscoring=(function(){
const { hasFinishedOnDoubleOrBullseye }=M.dartsCounter;
const { logger }=M.logger;
/**
 * Logic is ported from Python (Colab notebook DartsAutoscoring_PayloadManager) and must give the
 * same results, checked by test/python.test.js.
 * Use Map instead of object for Python dicts: object keys become strings and integer-like keys are
 * sorted, while Python keeps key types and insertion order (which decides ties).
 */

// Groups items into a Map by key, in insertion order (like Python defaultdict(list))
function groupBy(items, getKey) {
  const groups = new Map()
  for (const item of items) {
    const key = getKey(item)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return groups
}

/**
 * Scoring rules that are not in the Python notebook. Set a field to false to get the notebook's results.
 * - lateCameraEnabled: a camera that never saw dart 1 (or 2) and sees it for the first time in a later payload
 *   ("late camera"): its detections there with that dart's winning score belong to that dart, not to the later one,
 *   unless they are all the camera has left.
 */
const scoringOptions = { lateCameraEnabled: true }

function matchAndGroupPayloadsToDartThrows(
  dart1Payload,
  dart2Payload,
  dart3Payload,
  resetStatePayload = []
) {
  function filterResults(
    primaryResults,
    secondaryObjects,
    matchFn,
    toleranceInitial = 2,
    toleranceExtended = 3
  ) {
    const filteredResult = []
    const filteredIndexes = []

    for (const primary of primaryResults) {
      const detectedValues = []
      const detectedIndexes = []

      // First pass: toleranceInitial
      secondaryObjects.forEach((secondary, i) => {
        if (secondary.Cam === primary.Cam && matchFn(secondary, primary, toleranceInitial)) {
          detectedValues.push(secondary)
          detectedIndexes.push(i)
        }
      })

      if (detectedValues.length > 0) {
        for (let j = 0; j < detectedValues.length; j++) {
          const val = detectedValues[j]
          if (val.score === primary.score || Math.abs(val.dx - primary.dx) <= 4) {
            filteredResult.push(val)
            filteredIndexes.push(detectedIndexes[j])
            break
          }
        }
      }

      if (
        detectedValues.length === 0 ||
        (filteredResult.length > 0 && filteredResult[filteredResult.length - 1].Cam !== primary.Cam)
      ) {
        // Second pass: toleranceExtended
        for (let i = 0; i < secondaryObjects.length; i++) {
          const secondary = secondaryObjects[i]
          if (secondary.Cam === primary.Cam && matchFn(secondary, primary, toleranceExtended)) {
            filteredResult.push(secondary)
            filteredIndexes.push(i)
            break
          }
        }
      }
    }

    return [filteredResult, filteredIndexes]
  }

  function filterAndExtend(currentScore, payload, key, matchFn) {
    let objs = (payload || []).filter((o) => o.Cam != null && o.dx !== 0 && o.dy !== 0)
    const [res, idxs] = filterResults(currentScore[key], objs, matchFn)

    // Remove matched secondary objects by index (descending), like Python
    Array.from(new Set(idxs))
      .sort((a, b) => b - a)
      .forEach((i) => {
        objs.splice(i, 1)
      })

    currentScore[key].push(...res)
    return [currentScore, objs]
  }

  function filterWithoutExtend(currentScore, payload, key, matchFn) {
    let objs = (payload || []).filter((o) => o.Cam != null && o.dx !== 0 && o.dy !== 0)
    const [res, idxs] = filterResults(currentScore[key], objs, matchFn)

    Array.from(new Set(idxs))
      .sort((a, b) => b - a)
      .forEach((i) => {
        objs.splice(i, 1)
      })

    return [currentScore, objs]
  }

  function moveByValue(currentScore, objs, sourceKey, targetKey, dartNumber = null) {
    // currentScore here is identical to Python version
    function normalizeScore(v) {
      return v === -1 ? 0 : v
    }

    // 1) Winner from TARGET ONLY
    const [winScore, winBase, winMult] = getScoreFromDicts(currentScore[targetKey], dartNumber)

    if (winScore == null && winBase == null) {
      logger.enabled &&
        logger.log(
          `moveByValue NO WINNER IN TARGET sourceKey: ${sourceKey}, targetKey: ${targetKey}`
        )
      return [currentScore, objs]
    }

    // 2) Group objs by camera
    const groups = groupBy(objs, (o) => o.Cam)

    const moved = []
    const stayed = []

    // 3) Apply rules per camera
    for (const [cam, group] of groups) {
      // (baseScores computed but unused in current Python version)
      const baseScores = new Set(group.map((o) => o.base_score))

      logger.enabled &&
        logger.log(`multi-base-score CASE TEST sourceKey: ${sourceKey}, targetKey: ${targetKey}`)

      // All destination detections from SAME CAMERA
      const destSameCam = currentScore[targetKey].filter((d) => d.Cam == cam)
      logger.enabled && logger.log('destSameCam: ', destSameCam)

      // This camera never saw the destination dart
      if (!destSameCam.length) {
        // Late camera: it sees that dart for the first time here, so its detections with the destination's winning
        // value are that dart - unless they are all the camera has left (then they may be this dart)
        const late = scoringOptions.lateCameraEnabled
          ? group.filter(
              (o) =>
                normalizeScore(o.score) === winScore &&
                o.base_score === winBase &&
                o.multiplier === winMult
            )
          : []
        if (late.length && late.length < group.length) {
          for (const o of group) {
            if (late.includes(o)) {
              logger.enabled &&
                logger.log(
                  `Moved late camera Cam:${o.Cam} - Coord:${o.dx}-${o.dy} from state:${sourceKey} to state:${targetKey} score:${o.score}`
                )
              moved.push(o)
            } else {
              stayed.push(o)
            }
          }
        } else {
          // Python: keep all
          stayed.push(...group)
        }
        continue
      }

      // First pass: tolerance 5, using Map keyed by object reference
      let matchMap = new Map()
      for (const o of group) {
        const anyMatch = destSameCam.some((d) => coordinatesMatchTipsOnly(o, d, 5))
        matchMap.set(o, anyMatch)
      }

      let noMatchesAtAll = ![...matchMap.values()].some(Boolean)

      // Second pass only if ALL failed: tolerance 10
      if (noMatchesAtAll) {
        matchMap = new Map()
        for (const o of group) {
          const anyMatch = destSameCam.some((d) => coordinatesMatchTipsOnly(o, d, 10))
          matchMap.set(o, anyMatch)
        }
      }

      noMatchesAtAll = ![...matchMap.values()].some(Boolean)

      const debugMatchMap = {}
      group.forEach((o, idx) => {
        debugMatchMap[idx] = matchMap.get(o)
      })
      logger.enabled && logger.log(`Match map, CAM: ${cam}:`, debugMatchMap)

      // CASE A: all detections match dest → do nothing
      if ([...matchMap.values()].every(Boolean)) {
        logger.enabled && logger.log('CASE A: all detections match dest → do nothing')
        stayed.push(...group)
        continue
      }

      // CASE: no detections match dest at all
      if (![...matchMap.values()].some(Boolean)) {
        const candidates = group.filter(
          (o) =>
            normalizeScore(o.score) === winScore &&
            o.base_score === winBase &&
            o.multiplier === winMult
        )

        if (!candidates.length) {
          stayed.push(...group)
          continue
        }

        // "If that value is the only value for that camera don't remove it"
        if (group.length === 1 && candidates.length === 1) {
          stayed.push(...group)
          continue
        }

        // Otherwise, move all candidates, keep non-candidates
        for (const o of group) {
          if (candidates.includes(o)) {
            logger.enabled &&
              logger.log(
                `Moved Cam:${o.Cam} - Coord:${o.dx}-${o.dy} from state:${sourceKey} to state:${targetKey} score:${o.score}`
              )
            moved.push(o)
          } else {
            stayed.push(o)
          }
        }
      } else {
        // CASE B: some detections do NOT match dest
        for (const o of group) {
          const isWinner =
            normalizeScore(o.score) === winScore &&
            o.base_score === winBase &&
            o.multiplier === winMult
          const coordMatch = matchMap.get(o)

          logger.enabled &&
            logger.log(
              `is_winner ${isWinner}, coord_match: ${coordMatch}, score: ${winScore}-${normalizeScore(
                o.score
              )}, win_base: ${winBase}-${normalizeScore(o.base_score)}, muti: ${winMult}-${
                o.multiplier
              }`
            )
          logger.enabled &&
            logger.log(
              `CASE B: is_winner ${isWinner}, coord_match: ${coordMatch}, win_score: ${winScore}, normalizeScore: ${normalizeScore(
                o.score
              )}, score: ${o.score}, o:`,
              o
            )

          if (isWinner && coordMatch) {
            logger.enabled &&
              logger.log(
                `Moved CASE B Cam:${o.Cam} - Coord:${o.dx}-${o.dy} from state:${sourceKey} to state:${targetKey} score:${o.score}`
              )
            moved.push(o)
          } else {
            stayed.push(o)
          }
        }
      }
    }

    currentScore[targetKey].push(...moved)
    return [currentScore, stayed]
  }

  // If an object with the same Cam and same score already exists in the targetKey, the move should not happen for that object.
  function moveByValueSafe(currentScore, objs, sourceKey, targetKey) {
    const combined = []
    for (const el of currentScore[targetKey].concat(objs)) {
      const c = el.c || 0
      const w = c >= 200 ? 4 : c >= 150 ? 3 : 2
      for (let i = 0; i < w; i++) {
        combined.push(el.score)
      }
    }

    // Map keeps scores as numbers (object keys would be strings)
    const counts = new Map()
    for (const s of combined) {
      counts.set(s, (counts.get(s) || 0) + 1)
    }

    const maxc = counts.size ? Math.max(...counts.values()) : 0
    const dominants = new Set([...counts].filter(([, v]) => v === maxc).map(([s]) => s))

    const moved = []
    const stayed = []
    const groups = groupBy(objs, (o) => o.Cam)

    for (const [cam, group] of groups) {
      const groupScores = new Set(group.map((o) => o.score))

      if (groupScores.size > 1) {
        const existingT1 = new Set(
          currentScore[targetKey].filter((o) => o.Cam == cam).map((o) => o.score)
        )
        const existingT2 = new Set(
          currentScore['2'].filter((o) => o.Cam == cam).map((o) => o.score)
        )

        const groupScoresArr = Array.from(groupScores)
        const hasIntersection = (set, arr) => arr.some((s) => set.has(s))

        if (
          hasIntersection(existingT1, groupScoresArr) &&
          hasIntersection(existingT2, groupScoresArr)
        ) {
          stayed.push(...group)
          continue
        }

        const groupDominants = groupScoresArr.filter((s) => dominants.has(s))

        if (groupDominants.length > 1) {
          stayed.push(...group)
          continue
        }

        for (const o of group) {
          const alreadyInTarget = currentScore[targetKey].some(
            (t) => t.Cam === o.Cam && t.score === o.score
          )
          if (dominants.has(o.score) && !alreadyInTarget) {
            logger.enabled &&
              logger.log(
                `[SAFE MOVE] Cam:${o.Cam} - Coord:${o.dx}-${o.dy} from state:${sourceKey} to state:${targetKey} score:${o.score}`
              )
            moved.push(o)
          } else {
            stayed.push(o)
          }
        }
      } else {
        stayed.push(...group)
      }
    }

    currentScore[targetKey].push(...moved)
    return [currentScore, stayed]
  }

  function hasMultipleCamResults(objects, camValues = new Set([0, 1, 2, 3])) {
    return (objects || []).filter((obj) => camValues.has(obj.Cam)).length > 1
  }

  let dartsScore = {
    1: [],
    2: [],
    3: [],
    wait_for_additonal_payload: false,
  }

  let knownFalsePositives = { 1: [], 2: [], 3: [] }

  if (resetStatePayload && resetStatePayload.length > 0) {
    logger.enabled && logger.log('resetStatePayload:', resetStatePayload)
    knownFalsePositives['1'].push(...resetStatePayload.filter((o) => o.Cam != null && o.dx && o.dy))

    if (dart1Payload && dart1Payload.length) {
      let objs
      ;[knownFalsePositives, objs] = filterAndExtend(
        knownFalsePositives,
        dart1Payload,
        '1',
        coordinatesMatch
      )
      dart1Payload = objs
    }

    if (dart2Payload && dart2Payload.length) {
      let objs
      ;[knownFalsePositives, objs] = filterAndExtend(
        knownFalsePositives,
        dart2Payload,
        '1',
        coordinatesMatch
      )
      dart2Payload = objs
    }

    if (dart3Payload && dart3Payload.length) {
      let objs
      ;[knownFalsePositives, objs] = filterAndExtend(
        knownFalsePositives,
        dart3Payload,
        '1',
        coordinatesMatch
      )
      dart3Payload = objs
    }

    logger.enabled && logger.log('KNOWN_false_positives', knownFalsePositives)
  }

  if (dart1Payload && dart1Payload.length) {
    dartsScore['1'].push(...dart1Payload.filter((o) => o.Cam != null && o.dx && o.dy))
  }

  if (dart2Payload && dart2Payload.length) {
    let rem2
    ;[dartsScore, rem2] = filterAndExtend(dartsScore, dart2Payload, '1', coordinatesMatch)
    ;[dartsScore, rem2] = moveByValueSafe(dartsScore, rem2, '2', '1')
    dartsScore['2'].push(...rem2)
  }

  if (dart3Payload && dart3Payload.length) {
    let rem3
    ;[dartsScore, rem3] = filterWithoutExtend(dartsScore, dart3Payload, '1', coordinatesMatch)
    ;[dartsScore, rem3] = filterAndExtend(dartsScore, rem3, '2', coordinatesMatch)

    if (hasMultipleCamResults(rem3)) {
      ;[dartsScore, rem3] = filterWithoutExtend(dartsScore, rem3, '1', coordinatesMatchLoose)
      ;[dartsScore, rem3] = filterAndExtend(dartsScore, rem3, '2', coordinatesMatchLoose)
    }

    ;[dartsScore, rem3] = moveByValue(dartsScore, rem3, '3', '2')
    ;[dartsScore, rem3] = moveByValue(dartsScore, rem3, '3', '1')

    dartsScore['3'].push(...rem3)
  }

  return dartsScore
}

// Scoring changes the detections it gets (confidence boost in getScoreFromDicts), like the Python
// code. Python scores once; apps score after every payload, so the boost would add up on the same
// detections. Scoring copies gives Python's result however often the states are scored.
const copyItems = (items) => (items ? items.map((item) => ({ ...item })) : items)

function getAutoscoringResult({
  dart1Payload = null,
  dart2Payload = null,
  dart3Payload = null,
  resetStatePayload = null,
}) {
  const dartsScore = matchAndGroupPayloadsToDartThrows(
    copyItems(dart1Payload),
    copyItems(dart2Payload),
    copyItems(dart3Payload),
    copyItems(resetStatePayload)
  )

  // Get coordinates from all cameras for each dart
  const camerasCount = 4 // max number of cameras

  let dart1Coordinates = {}
  let dart2Coordinates = {}
  let dart3Coordinates = {}

  for (let cam = 0; cam < camerasCount; cam++) {
    const dart1Obj = dartsScore['1'].find((item) => item.Cam === cam)
    dart1Coordinates[cam] = dart1Obj ? { x: dart1Obj.dx, y: dart1Obj.dy } : { x: 0, y: 0 }

    const dart2Obj = dartsScore['2'].find((item) => item.Cam === cam)
    dart2Coordinates[cam] = dart2Obj ? { x: dart2Obj.dx, y: dart2Obj.dy } : { x: 0, y: 0 }

    const dart3Obj = dartsScore['3'].find((item) => item.Cam === cam)
    dart3Coordinates[cam] = dart3Obj ? { x: dart3Obj.dx, y: dart3Obj.dy } : { x: 0, y: 0 }
  }

  // const [dart1Score, dart2Score, dart3Score] = calculateScores(dartsScore)
  const dart1Score = getScoreFromDicts(dartsScore['1'], 1)
  const dart2Score = getScoreFromDicts(dartsScore['2'], 2)
  const dart3Score = getScoreFromDicts(dartsScore['3'], 3)

  const throwsData = {
    score1: {
      score: dart1Score[0],
      baseScore: dart1Score[1],
      multiplier: dart1Score[2],
      coordinates: dart1Coordinates,
    },
    score2: {
      score: dart2Score[0],
      baseScore: dart2Score[1],
      multiplier: dart2Score[2],
      coordinates: dart2Coordinates,
    },
    score3: {
      score: dart3Score[0],
      baseScore: dart3Score[1],
      multiplier: dart3Score[2],
      coordinates: dart3Coordinates,
    },
  }

  const totalScore = dart1Score[0] + dart2Score[0] + dart3Score[0]

  const hasFinishedOnDouble = hasFinishedOnDoubleOrBullseye(dart1Score, dart2Score, dart3Score)

  return {
    throwsData,
    totalScore,
    hasFinishedOnDouble,
  }
}

function coordinatesMatch(obj1, obj2, tolerance = 2) {
  if (!('bbx' in obj1) || !('bbx' in obj2)) {
    return (
      (Math.abs(obj1.dx - obj2.dx) <= tolerance && Math.abs(obj1.dy - obj2.dy) <= tolerance) ||
      Math.abs(obj1.dx - obj2.dx) + Math.abs(obj1.dy - obj2.dy) <= tolerance * 2
    )
  }

  // Check the dx and dy values first
  if (Math.abs(obj1.dx - obj2.dx) + Math.abs(obj1.dy - obj2.dy) <= 1) {
    logger.enabled &&
      logger.log(
        `Matched 0 dX diff < 1 obj1:${obj1['dx']}-${obj1['dy']} (${obj1['bbx']}-${obj1['bby']}) with obj2:${obj2['dx']}-${obj2['dy']} (${obj2['bbx']}-${obj2['bby']})`
      )
    return true
  }

  const bb_diff_x = Math.abs(obj1.bbx - obj2.bbx)
  const bb_diff_y = Math.abs(obj1.bby - obj2.bby)

  // Check the dx and dy values first
  if (
    Math.abs(obj1.dx - obj2.dx) <= 1 &&
    Math.abs(obj1.dy - obj2.dy) <= 1 &&
    bb_diff_x <= 5 &&
    bb_diff_y <= 5
  ) {
    logger.enabled &&
      logger.log(
        `Matched 1 dX diff < 1 obj1:${obj1['dx']}-${obj1['dy']} (${obj1['bbx']}-${obj1['bby']}) with obj2:${obj2['dx']}-${obj2['dy']} (${obj2['bbx']}-${obj2['bby']})`
      )
    return true
  }

  // Check the dx and dy values first
  if (
    Math.abs(obj1.dx - obj2.dx) <= 1 &&
    Math.abs(obj1.dy - obj2.dy) <= 2 &&
    bb_diff_x <= 2 &&
    bb_diff_y <= 2
  ) {
    logger.enabled &&
      logger.log(
        `Matched 2 dX diff < 1 obj1:${obj1['dx']}-${obj1['dy']} (${obj1['bbx']}-${obj1['bby']}) with obj2:${obj2['dx']}-${obj2['dy']} (${obj2['bbx']}-${obj2['bby']})`
      )
    return true
  }

  if (
    Math.abs(obj1.dy - obj2.dy) <= 1 &&
    Math.abs(obj1.dx - obj2.dx) <= 2 &&
    bb_diff_x <= 2 &&
    bb_diff_y <= 2
  ) {
    logger.enabled &&
      logger.log(
        `Matched 2 dY diff < 1 obj1:${obj1['dx']}-${obj1['dy']} (${obj1['bbx']}-${obj1['bby']}) with obj2:${obj2['dx']}-${obj2['dy']} (${obj2['bbx']}-${obj2['bby']})`
      )
    return true
  }

  // Set the default tolerance for bbx and bby
  const bb_tolerance = tolerance

  let tips_tolerance
  if (bb_diff_x <= 1 && bb_diff_y <= 1) {
    tips_tolerance = tolerance * 3
  } else if (bb_diff_x <= bb_tolerance && bb_diff_y <= bb_tolerance) {
    tips_tolerance = tolerance * 2
  } else {
    tips_tolerance = tolerance
  }

  // Check if both dx, dy, bbx, and bby are within the adjusted tolerances
  if (
    Math.abs(obj1.dx - obj2.dx) <= tips_tolerance &&
    Math.abs(obj1.dy - obj2.dy) <= tips_tolerance &&
    Math.abs(obj1.bbx - obj2.bbx) <= bb_tolerance &&
    Math.abs(obj1.bby - obj2.bby) <= bb_tolerance
  ) {
    logger.enabled &&
      logger.log(
        `Matched Tips tolerance obj1:${obj1['dx']}-${obj1['dy']} with obj2:${obj2['dx']}-${obj2['dy']}`
      )
    return true
  }

  // Additional check if tips are within tolerance and one of the bb coordinates is identical
  if (Math.abs(obj1.dx - obj2.dx) <= tolerance && Math.abs(obj1.dy - obj2.dy) <= tolerance) {
    if (bb_diff_x <= tolerance || bb_diff_y <= tolerance) {
      if (bb_diff_x < tolerance) {
        logger.enabled &&
          logger.log(
            `Matched bb_diff_y < 9 obj1:${obj1['dx']}-${obj1['dy']} with obj2:${obj2['dx']}-${obj2['dy']} .. bb_diff_x: ${bb_diff_x}, tolerance: ${tolerance}`
          )
        return bb_diff_y <= 9
      }
      if (bb_diff_y <= tolerance) {
        logger.enabled &&
          logger.log(
            `Matched bb_diff_y < 6 obj1:${obj1['dx']}-${obj1['dy']} with obj2:${obj2['dx']}-${obj2['dy']}.. bb_diff_x: ${bb_diff_x}, tolerance: ${tolerance}`
          )
        return bb_diff_x <= 6
      }
    }
  }

  return false
}

function coordinatesMatchLoose(obj1, obj2, tolerance = 2) {
  if (!('bbx' in obj1) || !('bbx' in obj2)) {
    return (
      (Math.abs(obj1.dx - obj2.dx) <= tolerance && Math.abs(obj1.dy - obj2.dy) <= tolerance) ||
      Math.abs(obj1.dx - obj2.dx) + Math.abs(obj1.dy - obj2.dy) <= tolerance * 2
    )
  }

  const dx = Math.abs(obj1.dx - obj2.dx)
  const dy = Math.abs(obj1.dy - obj2.dy)

  if ((dx <= tolerance && dy <= tolerance) || dx + dy <= tolerance * 2) {
    const isYLowerAndTipsVeryClose =
      Math.abs(obj1.bbx - obj2.bbx) <= 3 && Math.abs(obj1.bby - obj2.bby) <= 17
    if (isYLowerAndTipsVeryClose) {
      logger.enabled &&
        logger.log(
          `Matched Loose: is_y_lower_and_tips_very_close obj1:${obj1['dx']}-${obj1['dy']} with obj2:${obj2['dx']}-${obj2['dy']} SCORE: ${obj1['score']}`
        )
      return true
    }
  }

  return false
}

function coordinatesMatchTipsOnly(obj1, obj2, tolerance = 2) {
  if (!('bbx' in obj1) || !('bbx' in obj2)) {
    return (
      (Math.abs(obj1.dx - obj2.dx) <= tolerance && Math.abs(obj1.dy - obj2.dy) <= tolerance) ||
      Math.abs(obj1.dx - obj2.dx) + Math.abs(obj1.dy - obj2.dy) <= tolerance * 2
    )
  }

  const dx = Math.abs(obj1.dx - obj2.dx)
  const dy = Math.abs(obj1.dy - obj2.dy)

  if ((dx <= tolerance && dy <= tolerance) || dx + dy <= tolerance * 2) {
    return true
  }

  return false
}

function getKeyWithMaxValue(scoreDict) {
  return scoreDict ? Math.max(...Object.keys(scoreDict)) : 0
}

function removeFarScoreDuplicates(score_dicts, distance_threshold = 30) {
  function isClose(obj1, obj2, threshold) {
    return Math.abs(obj1.dx - obj2.dx) <= threshold && Math.abs(obj1.dy - obj2.dy) <= threshold
  }

  function clusterObjects(group) {
    const clusters = []
    for (const obj of group) {
      let placed = false
      for (const cluster of clusters) {
        if (cluster.some((member) => isClose(obj, member, distance_threshold))) {
          cluster.push(obj)
          placed = true
          break
        }
      }
      if (!placed) clusters.push([obj])
    }
    return clusters
  }

  // Group by (Cam, score)
  const grouped = {}
  for (const obj of score_dicts) {
    const key = JSON.stringify([obj.Cam, obj.score])
    if (!grouped[key]) grouped[key] = []
    grouped[key].push(obj)
  }

  const result = []
  for (const group of Object.values(grouped)) {
    const clusters = clusterObjects(group)
    // Pick the cluster whose highest-confidence member (c) is greatest
    const bestCluster = clusters.reduce((best, current) => {
      const bestMax = Math.max(...best.map((o) => o.c))
      const currentMax = Math.max(...current.map((o) => o.c))
      return currentMax > bestMax ? current : best
    }, clusters[0])

    result.push(...bestCluster)
  }

  return result
}

function deduplicateCameraDetections(scoreDicts) {
  /**
   * Remove duplicate detections from the same camera for the same score,
   * keeping only the one with the highest confidence.
   */
  const bestPerCamScore = {}
  const others = []

  for (const det of scoreDicts) {
    const camId = det.Cam
    const score = det.score

    if (camId != null && score != null) {
      const key = `${camId}::${score}` // tuple-like key
      const currentBest = bestPerCamScore[key]
      const currentConf = currentBest ? currentBest.c ?? 0 : -1
      const newConf = det.c ?? 0
      if (!currentBest || newConf > currentConf) {
        bestPerCamScore[key] = det
      }
    } else {
      others.push(det)
    }
  }

  return [...Object.values(bestPerCamScore), ...others]
}

function filterAndKeepOneClusterPerCamera(scoreDicts, maxDist = 20) {
  const camGroups = groupBy(scoreDicts, (d) => d.Cam)

  const filtered = []

  for (const detections of camGroups.values()) {
    if (detections.length <= 1) {
      filtered.push(...detections)
      continue
    }

    const clusters = []

    for (const d of detections) {
      let assigned = false
      for (const c of clusters) {
        if (
          c.some(
            (existing) =>
              Math.abs(existing.dx - d.dx) <= maxDist && Math.abs(existing.dy - d.dy) <= maxDist
          )
        ) {
          c.push(d)
          assigned = true
          break
        }
      }
      if (!assigned) clusters.push([d])
    }

    const sizes = clusters.map((c) => c.length)
    const maxSize = Math.max(...sizes)
    const biggestClusters = clusters.filter((c) => c.length === maxSize)

    if (biggestClusters.length === 1) {
      filtered.push(...biggestClusters[0])
    } else {
      filtered.push(...detections)
    }
  }

  if (filtered.length !== scoreDicts.length) {
    logger.enabled && logger.log('REMOVED SOME SCORES THAT WERE NOT IN THE MAIN CLUSTER')
  }

  // Python prints if some detections were removed; skipped here per your note on logs.
  return filtered
}

function getScoreFromDicts(scoreDicts, dartNumber = null) {
  if (!scoreDicts || scoreDicts.length === 0) {
    return [0, 0, 0]
  }

  scoreDicts = filterAndKeepOneClusterPerCamera(scoreDicts)

  // Optional cleanup based on dart position
  if (dartNumber === 3) {
    scoreDicts = deduplicateCameraDetections(scoreDicts)
  } else if (dartNumber === 2) {
    scoreDicts = removeFarScoreDuplicates(scoreDicts)
  }

  const sanitizeMinusOneResult = (result) => {
    const [score, base, mult] = result
    return score === -1 ? [0, base, mult] : result
  }

  // 1) Black-entry boost
  const hasBlackEntry = scoreDicts.some((d) => d.color === 'black')
  if (hasBlackEntry && scoreDicts.length < 5) {
    const baseScoreCounts = {}
    for (const d of scoreDicts) {
      const base = d.base_score
      baseScoreCounts[base] = (baseScoreCounts[base] || 0) + 1
    }
    for (const d of scoreDicts) {
      if (d.color == null) {
        const base = d.base_score
        if (baseScoreCounts[base] >= 2) {
          logger.enabled && logger.log(`BOOSTED c by 50: ${JSON.stringify(d)}`)
          d.c = (d.c || 0) + 50
        }
      }
    }
  }

  // STEP 1 — Camera-normalized weights × confidence boost
  const camGroups = {}
  for (const d of scoreDicts) {
    if (!camGroups[d.Cam]) camGroups[d.Cam] = []
    camGroups[d.Cam].push(d)
  }

  for (const detections of Object.values(camGroups)) {
    const detectionsPerCam = detections.length
    const normW = detectionsPerCam ? 1.0 / detectionsPerCam : 0.0

    for (const d of detections) {
      const c = d.c || 0
      let confBoost
      if (c >= 200) confBoost = 5
      else if (c >= 150) confBoost = 3
      else if (c >= 110) confBoost = 2
      else confBoost = 1

      d.effective_weight = normW * confBoost
    }
  }

  // STEP 2 — Build base_score → multiplier accumulators
  // Maps (not objects) keep keys as numbers in insertion order, like Python dicts - order decides ties
  const baseScoreCounter = new Map()

  for (const d of scoreDicts) {
    const base = d.base_score
    const mult = d.multiplier
    const score = d.score
    const conf = d.c || 0
    const dy = d.dy || 0
    const w = d.effective_weight || 0.0

    if (base == null || mult == null || score == null) continue

    if (!baseScoreCounter.has(base)) {
      baseScoreCounter.set(base, {
        total_weight: 0.0,
        weighted_confidence: 0.0,
        weighted_dY: 0.0,
        multipliers: new Map(),
      })
    }

    const baseData = baseScoreCounter.get(base)
    baseData.total_weight += w
    baseData.weighted_confidence += conf * w
    baseData.weighted_dY += dy * w

    if (!baseData.multipliers.has(mult)) {
      baseData.multipliers.set(mult, {
        scores: [],
        total_weight: 0.0,
        weighted_confidence: 0.0,
        weighted_dY: 0.0,
      })
    }

    const multData = baseData.multipliers.get(mult)
    multData.scores.push([score, base, mult])
    multData.total_weight += w
    multData.weighted_confidence += conf * w
    multData.weighted_dY += dy * w
  }

  if (baseScoreCounter.size === 0) {
    return [0, null, null]
  }

  // STEP 3 — Pick winning base_score with tie rules
  const baseKeysPartial = new Map()
  for (const [base, data] of baseScoreCounter) {
    baseKeysPartial.set(base, [data.total_weight, data.weighted_confidence])
  }

  const maxPartialKey = [...baseKeysPartial.values()].reduce((a, b) =>
    a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]) ? a : b
  )

  const tiedBases = [...baseKeysPartial]
    .filter(([_, key]) => key[0] === maxPartialKey[0] && key[1] === maxPartialKey[1])
    .map(([base]) => base)

  // First base with the highest weighted dY wins, like Python max()
  const maxByWeightedDy = (bases) =>
    bases.reduce((a, b) =>
      baseScoreCounter.get(b).weighted_dY > baseScoreCounter.get(a).weighted_dY ? b : a
    )

  let winningBase
  if (tiedBases.length === 1) {
    winningBase = tiedBases[0]
    logger.enabled &&
      logger.log(
        `WINNING BASE winning_base: ${winningBase} tied_bases base_keys_partial: ${JSON.stringify([
          ...baseKeysPartial,
        ])} - score_dicts: ${JSON.stringify(scoreDicts)}`
      )
  } else {
    const baseHasColor = new Map()
    for (const base of tiedBases) {
      baseHasColor.set(
        base,
        scoreDicts.some((d) => d.base_score === base && d.color != null)
      )
    }

    const noColorBases = tiedBases.filter((b) => !baseHasColor.get(b))

    if (noColorBases.length === 1) {
      winningBase = noColorBases[0]
      logger.enabled && logger.log(`WINNING BASE winning_base: ${winningBase} no_color_bases`)
    } else if (noColorBases.length > 1) {
      winningBase = maxByWeightedDy(noColorBases)
      logger.enabled &&
        logger.log(`WINNING BASE winning_base: ${winningBase} no_color_bases-weighted_dY`)
    } else {
      winningBase = maxByWeightedDy(tiedBases)
      logger.enabled &&
        logger.log(`WINNING BASE winning_base: ${winningBase} tied_bases-weighted_dY`)
    }
  }

  if (winningBase === -1) {
    logger.enabled && logger.log(`WINNING BASE IS -1`)
    return sanitizeMinusOneResult([0, -1.0, 1])
  }

  // STEP 4 — Multiplier selection restricted to winning base
  // Python iterates a set of small ints, which goes in ascending order
  const allowedMultipliers = [...baseScoreCounter.get(winningBase).multipliers.keys()].sort(
    (a, b) => a - b
  )

  const globalMultStats = new Map()
  for (const d of scoreDicts) {
    const mult = d.multiplier
    const conf = d.c || 0
    const dy = d.dy || 0
    const w = d.effective_weight || 0.0

    if (!globalMultStats.has(mult)) {
      globalMultStats.set(mult, { total_weight: 0.0, weighted_confidence: 0.0, weighted_dY: 0.0 })
    }

    const m = globalMultStats.get(mult)
    m.total_weight += w
    m.weighted_confidence += conf * w
    m.weighted_dY += dy * w
  }

  let winningMult = null
  let bestMultKey = [-1, -1, -1]

  for (const mult of allowedMultipliers) {
    const d = globalMultStats.get(mult)
    const key = [d.total_weight, d.weighted_confidence, d.weighted_dY]

    if (
      key[0] > bestMultKey[0] ||
      (key[0] === bestMultKey[0] && key[1] > bestMultKey[1]) ||
      (key[0] === bestMultKey[0] && key[1] === bestMultKey[1] && key[2] > bestMultKey[2])
    ) {
      bestMultKey = key
      winningMult = mult
    }
  }

  const bestScores = baseScoreCounter.get(winningBase).multipliers.get(winningMult).scores

  if (bestScores && bestScores.length > 0) {
    return sanitizeMinusOneResult(bestScores[0])
  }

  return [0, 0, 0]
}

function calculateScores(dartsScore) {
  const dart1Score = getScoreFromDicts(dartsScore['1'], 1)
  const dart2Score = getScoreFromDicts(dartsScore['2'], 2)
  const dart3Score = getScoreFromDicts(dartsScore['3'], 3)

  const totalScore1 = dart1Score[0]
  const totalScore2 = dart2Score[0]
  const totalScore3 = dart3Score[0]

  return [totalScore1, totalScore2, totalScore3]
}


return {scoringOptions,getAutoscoringResult,coordinatesMatch,matchAndGroupPayloadsToDartThrows,calculateScores};})();
M.payloadManager=(function(){
const {
  coordinatesMatch,
  matchAndGroupPayloadsToDartThrows,
  calculateScores,
}=M.autoscoring;
const { logger }=M.logger;
const { compareTimestamps, timestampDiffMs }=M.timestamps;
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
class PayloadHelper {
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
class PayloadManager {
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

return {PayloadHelper,PayloadManager};})();
M.board=(function(){
const { getAutoscoringResult }=M.autoscoring;
const { PayloadHelper, PayloadManager }=M.payloadManager;
const { compareTimestamps }=M.timestamps;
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
class AutoscoringBoard {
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

return {AutoscoringBoard};})();
window.DartArenaSeerPayloadHelper=Object.freeze({AutoscoringBoard:M.board.AutoscoringBoard,parsePayload:M.timestamps.parsePayload,setLogger:M.logger.setLogger});})();