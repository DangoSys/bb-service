import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

/** Default number of bytes read from the end of the log file. */
export const TAIL_BYTES = 256 * 1024

/** Read the last `byteLimit` bytes of a file as UTF-8 text. */
export function readTailFile(file: string, byteLimit = TAIL_BYTES): string {
  const fd = openSync(file, 'r')
  try {
    const { size } = fstatSync(fd)
    if (size === 0) return ''
    const start = Math.max(0, size - byteLimit)
    const buffer = Buffer.allocUnsafe(size - start)
    let offset = 0
    while (offset < buffer.length) {
      const read = readSync(fd, buffer, offset, buffer.length - offset, start + offset)
      if (read <= 0) break
      offset += read
    }
    const text = buffer.toString('utf8', 0, offset)
    // A partial multibyte sequence at the head decodes to one replacement char.
    return start === 0 ? text : text.replace(/^\uFFFD+/, '')
  } finally {
    closeSync(fd)
  }
}
