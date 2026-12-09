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
export const compareTimestamps = (a, b) => {
  const x = toComparable(a)
  const y = toComparable(b)
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * Milliseconds from one timestamp to another (number, BigInt or digit string, in nanoseconds); null when either is
 * missing. Computed with BigInt, so nanosecond strings stay exact.
 */
export const timestampDiffMs = (from, to) => {
  if (from === null || from === undefined || to === null || to === undefined) return null
  const toBigInt = (t) => (typeof t === 'bigint' ? t : BigInt(typeof t === 'number' ? Math.round(t) : t))
  return Number(toBigInt(to) - toBigInt(from)) / 1e6
}

/**
 * JSON.parse that keeps integers with 16+ digits exact, as strings (e.g. nanosecond timestamps).
 */
export const parsePayload = (text) => {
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
