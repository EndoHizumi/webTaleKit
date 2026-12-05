/** UTF-8 bytes (Uint8Array) to a string; QuickJS has no TextDecoder. */
export const decodeUtf8 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]
    let cp, n
    if (b < 0x80) { cp = b; n = 1 }
    else if ((b & 0xe0) === 0xc0) { cp = b & 0x1f; n = 2 }
    else if ((b & 0xf0) === 0xe0) { cp = b & 0x0f; n = 3 }
    else { cp = b & 0x07; n = 4 }
    if (i + n > bytes.length) break // an incomplete character at the end
    for (let k = 1; k < n; k++) cp = (cp << 6) | (bytes[i + k] & 0x3f)
    s += String.fromCodePoint(cp)
    i += n
  }
  return s
}
