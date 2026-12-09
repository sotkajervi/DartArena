// dart = [score, base_score, multiplier]
// Used for Payload manager / autoscoring calculation
export const hasFinishedOnDoubleOrBullseye = (dart1, dart2, dart3) => {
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
