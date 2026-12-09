import { hasFinishedOnDoubleOrBullseye } from './dartsCounter.js'
import { logger } from './logger.js'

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

export {
  scoringOptions,
  getAutoscoringResult,
  coordinatesMatch,
  matchAndGroupPayloadsToDartThrows,
  calculateScores,
}
