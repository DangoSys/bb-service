/**
 * Minimal hand-written TOML subset parser for the chip-designer tools.
 *
 * The plugin must not add runtime dependencies and none of the pinned
 * `@deepseek-ai/*` packages expose a TOML parser, so this module implements
 * exactly the subset used by the Buckyball example TOMLs (chip.toml, topology
 * and tile configs, core manifests, balldomain registries, regression batch
 * files):
 *
 * - `[table]` and `[[array-of-tables]]` headers, including dotted paths;
 * - `key = value` pairs with dotted keys;
 * - basic strings (`"..."` with escapes), literal strings (`'...'`), and
 *   their multi-line variants (`"""`, `'''`);
 * - integers (decimal/hex/octal/binary, underscores, signs), floats,
 *   booleans;
 * - arrays (possibly spanning lines, nested, with trailing commas) and
 *   inline tables (`{ k = v, ... }`, newlines tolerated inside).
 *
 * Anything outside the subset (unknown escape sequences, unrecognized scalar
 * atoms such as datetimes, genuinely malformed input) throws
 * {@link TomlParseError} carrying a 1-based line number so callers can surface
 * a precise error message.
 * @module dsh-chip-designer/tools/toml-mini
 */

/** Any TOML value produced by this parser. */
export type TomlValue = string | number | boolean | TomlValue[] | TomlTable

/** A TOML table: a plain string-keyed object. */
export interface TomlTable {
  [key: string]: TomlValue
}

/** Parse failure with the 1-based source line where it was detected. */
export class TomlParseError extends Error {
  /** 1-based line number of the offending token. */
  readonly line: number

  constructor(message: string, line: number) {
    super(`${message} (line ${line})`)
    this.name = 'TomlParseError'
    this.line = line
  }
}

/** Typed accessor: value is a string. */
export function tomlString(value: TomlValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/** Typed accessor: value is a finite number. */
export function tomlNumber(value: TomlValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Typed accessor: value is a table. */
export function tomlTable(value: TomlValue | undefined): TomlTable | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as TomlTable : undefined
}

/** Typed accessor: value is an array. */
export function tomlArray(value: TomlValue | undefined): TomlValue[] | undefined {
  return Array.isArray(value) ? value : undefined
}

interface Token {
  kind: 'newline' | '[' | ']' | '{' | '}' | '=' | ',' | '.' | 'string' | 'atom'
  /** Decoded value for `string` tokens, raw text for `atom` tokens. */
  value?: string
  line: number
}

const ATOM_START = /[A-Za-z0-9_+-]/
const ATOM_BODY = /[A-Za-z0-9_-]/
const NUMBER_START = /[0-9]/
const NUMBER_BODY = /[0-9a-zA-Z_+-.:]/

function isTable(value: TomlValue | undefined): value is TomlTable {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Scan a quoted string starting at `text[i]` (`"`, `'`, `"""` or `'''`). */
function scanString(text: string, start: number, line: number): { value: string, end: number, endLine: number } {
  const quote = text[start]
  const triple = text.slice(start, start + 3) === quote.repeat(3)
  const delimiter = triple ? quote.repeat(3) : quote
  let i = start + delimiter.length
  if (triple && text[i] === '\n') {
    // A newline immediately after the opening delimiter is trimmed.
    i++
    line++
  }
  let out = ''
  for (;;) {
    if (i >= text.length) throw new TomlParseError('unterminated string', line)
    const ch = text[i]
    if (ch === '\n') {
      if (!triple) throw new TomlParseError('newline in single-line string', line)
      out += ch
      i++
      line++
      continue
    }
    if (text.slice(i, i + delimiter.length) === delimiter) {
      return { value: out, end: i + delimiter.length, endLine: line }
    }
    if (ch === '\\' && quote === '"') {
      // Line-ending backslash trims following whitespace (TOML line
      // continuation) in multi-line basic strings. Every other escape
      // decodes in place; unknown escape sequences throw.
      const continuation = /^[ \t]*\r?\n[ \t]*/.exec(text.slice(i + 1))
      if (triple && continuation) {
        line++
        i += 1 + continuation[0].length
        continue
      }
      i++
      const esc = text[i]
      if (esc === undefined) throw new TomlParseError('unterminated escape sequence', line)
      switch (esc) {
        case 'b': out += '\b'; break
        case 't': out += '\t'; break
        case 'n': out += '\n'; break
        case 'f': out += '\f'; break
        case 'r': out += '\r'; break
        case '"': out += '"'; break
        case '\\': out += '\\'; break
        case 'u': case 'U': {
          const width = esc === 'u' ? 4 : 8
          const hex = text.slice(i + 1, i + 1 + width)
          if (!/^[0-9a-fA-F]+$/.test(hex)) throw new TomlParseError(`invalid unicode escape`, line)
          out += String.fromCodePoint(Number.parseInt(hex, 16))
          i += width
          break
        }
        default:
          throw new TomlParseError(`unknown escape sequence "\\${esc}" in basic string`, line)
      }
      i++
      continue
    }
    out += ch
    i++
  }
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  let line = 1
  const push = (kind: Token['kind'], value?: string): void => {
    tokens.push({ kind, value, line })
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\n') {
      push('newline')
      i++
      line++
      continue
    }
    if (ch === '\r' || ch === ' ' || ch === '\t') {
      i++
      continue
    }
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') i++
      continue
    }
    if (ch === '[' || ch === ']' || ch === '{' || ch === '}' || ch === '=' || ch === ',' || ch === '.') {
      push(ch)
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      const scanned = scanString(text, i, line)
      push('string', scanned.value)
      i = scanned.end
      line = scanned.endLine
      continue
    }
    // Numbers may start with a sign or dot; bare keys/words use ATOM_BODY.
    const numberish = (ch === '+' || ch === '-' || ch === '.') && NUMBER_START.test(text[i + 1] ?? '')
    if (ATOM_START.test(ch) || numberish) {
      const body = numberish ? NUMBER_BODY : ATOM_BODY
      let j = i
      while (j < text.length && body.test(text[j])) j++
      // A bare-key alphabet scan stops at '.', so extend the atom across a
      // dot that sits between digits (floats like `1.5e3`); dotted keys such
      // as `rocketCore.mulDiv` are unaffected because their segments do not
      // end in a digit before the dot.
      while (text[j] === '.' && /\d/.test(text[j - 1] ?? '') && /\d/.test(text[j + 1] ?? '')) {
        j++
        while (j < text.length && NUMBER_BODY.test(text[j])) j++
      }
      if (j === i) {
        // A sign atom start with no atom body (e.g. a bare `+`): the scan
        // would never advance, so report the malformed input instead of
        // looping forever.
        throw new TomlParseError(`unexpected character ${JSON.stringify(ch)} in atom`, line)
      }
      push('atom', text.slice(i, j))
      i = j
      continue
    }
    throw new TomlParseError(`unexpected character ${JSON.stringify(ch)}`, line)
  }
  return tokens
}

/** Interpret a bare atom token as boolean or number; anything else throws. */
function interpretAtom(text: string, line: number): TomlValue {
  if (text === 'true') return true
  if (text === 'false') return false
  const t = text.replace(/_/g, '')
  if (/^[+-]?\d+$/.test(t)) return Number(t)
  if (/^[+-]?0x[0-9a-f]+$/i.test(t)
    || /^[+-]?0o[0-7]+$/i.test(t)
    || /^[+-]?0b[01]+$/i.test(t)) return Number(t)
  if (/^[+-]?(\d+(\.\d+)?)([eE][+-]?\d+)?$/.test(t)) return Number(t)
  if (/^[+-]?inf$/i.test(t)) return Number(t.replace(/inf/i, 'Infinity'))
  if (/^[+-]?nan$/i.test(t)) return Number.NaN
  throw new TomlParseError(`unrecognized scalar atom ${JSON.stringify(text)} (datetimes are outside the supported subset)`, line)
}

/** Read a dotted key path (`a.b.c` or quoted segments) as a string array. */
function parseKeyPath(tokens: Token[], pos: { value: number }): { path: string[], line: number } {
  const parts: string[] = []
  for (;;) {
    const token = tokens[pos.value]
    if (!token || (token.kind !== 'atom' && token.kind !== 'string')) {
      throw new TomlParseError('expected key', token?.line ?? 1)
    }
    parts.push(String(token.value))
    pos.value++
    if (tokens[pos.value]?.kind === '.') {
      pos.value++
      continue
    }
    return { path: parts, line: token.line }
  }
}

/** Descend into (or create) the sub-table `key` of `table`. */
function descend(table: TomlTable, key: string, line: number): TomlTable {
  const existing = table[key]
  if (existing === undefined) {
    const created: TomlTable = {}
    table[key] = created
    return created
  }
  if (Array.isArray(existing)) {
    const last = existing[existing.length - 1]
    if (isTable(last)) return last
    throw new TomlParseError(`cannot extend non-table entry "${key}"`, line)
  }
  if (isTable(existing)) return existing
  throw new TomlParseError(`key "${key}" is not a table`, line)
}

/** Assign `value` at the dotted `path` inside `table`, creating intermediates. */
function assignInto(table: TomlTable, path: string[], value: TomlValue, line: number): void {
  let cursor = table
  for (let i = 0; i < path.length - 1; i++) cursor = descend(cursor, path[i], line)
  const last = path[path.length - 1]
  if (cursor[last] !== undefined) {
    throw new TomlParseError(`duplicate key "${last}"`, line)
  }
  cursor[last] = value
}

function parseValue(tokens: Token[], pos: { value: number }): TomlValue {
  const token = tokens[pos.value]
  if (!token) throw new TomlParseError('unexpected end of input', tokens[tokens.length - 1]?.line ?? 1)
  pos.value++
  switch (token.kind) {
    case 'string':
      return String(token.value)
    case 'atom':
      return interpretAtom(String(token.value), token.line)
    case '[': {
      const array: TomlValue[] = []
      for (;;) {
        while (tokens[pos.value]?.kind === 'newline') pos.value++
        if (tokens[pos.value] === undefined) throw new TomlParseError('unterminated array', token.line)
        if (tokens[pos.value].kind === ']') {
          pos.value++
          return array
        }
        array.push(parseValue(tokens, pos))
        while (tokens[pos.value]?.kind === 'newline') pos.value++
        const separator = tokens[pos.value]
        if (separator === undefined) throw new TomlParseError('unterminated array', token.line)
        pos.value++
        if (separator.kind === ']') return array
        if (separator.kind !== ',') {
          throw new TomlParseError(`expected ',' or ']' in array`, separator.line)
        }
      }
    }
    case '{': {
      const table: TomlTable = {}
      for (;;) {
        while (tokens[pos.value]?.kind === 'newline') pos.value++
        if (tokens[pos.value] === undefined) throw new TomlParseError('unterminated inline table', token.line)
        if (tokens[pos.value].kind === '}') {
          pos.value++
          return table
        }
        const key = parseKeyPath(tokens, pos)
        const equals = tokens[pos.value]
        if (!equals || equals.kind !== '=') {
          throw new TomlParseError(`expected '=' in inline table`, equals?.line ?? token.line)
        }
        pos.value++
        assignInto(table, key.path, parseValue(tokens, pos), key.line)
        while (tokens[pos.value]?.kind === 'newline') pos.value++
        const separator = tokens[pos.value]
        if (separator === undefined) throw new TomlParseError('unterminated inline table', token.line)
        pos.value++
        if (separator.kind === '}') return table
        if (separator.kind !== ',') {
          throw new TomlParseError(`expected ',' or '}' in inline table`, separator.line)
        }
      }
    }
    default:
      throw new TomlParseError(`unexpected token ${token.kind} for value`, token.line)
  }
}

/**
 * Parse a TOML document into a nested table. See the module doc for the
 * supported subset. Throws {@link TomlParseError} on malformed input.
 */
export function parseToml(text: string): TomlTable {
  const tokens = tokenize(text)
  const pos: { value: number } = { value: 0 }
  const root: TomlTable = {}
  let current: TomlTable = root
  for (;;) {
    while (tokens[pos.value]?.kind === 'newline') pos.value++
    if (pos.value >= tokens.length) return root
    const token = tokens[pos.value]
    if (token.kind === '[') {
      const openLine = token.line
      pos.value++
      const array = tokens[pos.value]?.kind === '['
      if (array) pos.value++
      const key = parseKeyPath(tokens, pos)
      const close = tokens[pos.value]
      if (!close || close.kind !== ']') throw new TomlParseError(`expected ']'`, close?.line ?? openLine)
      pos.value++
      if (array) {
        const close2 = tokens[pos.value]
        if (!close2 || close2.kind !== ']') throw new TomlParseError(`expected ']]'`, close2?.line ?? openLine)
        pos.value++
      }
      let table = root
      for (let i = 0; i < key.path.length - 1; i++) table = descend(table, key.path[i], key.line)
      const last = key.path[key.path.length - 1]
      if (array) {
        const existing = table[last]
        const entry: TomlTable = {}
        if (existing === undefined) table[last] = [entry]
        else if (Array.isArray(existing)) existing.push(entry)
        else throw new TomlParseError(`"${last}" is not an array of tables`, key.line)
        current = entry
      } else {
        const existing = table[last]
        if (existing === undefined) {
          const created: TomlTable = {}
          table[last] = created
          current = created
        } else if (isTable(existing)) {
          current = existing
        } else {
          throw new TomlParseError(`"${last}" is not a table`, key.line)
        }
      }
    } else {
      const key = parseKeyPath(tokens, pos)
      const equals = tokens[pos.value]
      if (!equals || equals.kind !== '=') {
        throw new TomlParseError(`expected '=' after key`, equals?.line ?? key.line)
      }
      pos.value++
      assignInto(current, key.path, parseValue(tokens, pos), key.line)
    }
    // Each statement must end at a newline or end of input.
    const end = tokens[pos.value]
    if (end !== undefined && end.kind !== 'newline') {
      throw new TomlParseError(`unexpected trailing ${end.kind}`, end.line)
    }
  }
}
