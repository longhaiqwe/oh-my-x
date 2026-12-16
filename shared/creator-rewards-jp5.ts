/**
 * Jetfuel JP-5 二进制响应文本提取器。
 *
 * X 的 `/i/jfapi/creators/original_content_rewards` 返回按 4 字节小端长度分帧的 JP-5 流：
 * 帧内把组件树（els）与属性表（props）分开存放，相同字符串只存一次并由多个节点通过下标复用。
 * 因此当首笔发放金额与顶部「累计收益发放」数值相同时，原始字节流中金额文本只出现一次；
 * 按渲染树顺序解码才能把「付款」列表里的每笔金额与日期一一还原。
 *
 * 任何格式变化或非 JP-5 文本都会安全返回 null，由上层降级走纯文本解析。
 */

interface Jp5Element {
  type: number
  props: Map<number, number>
  children: number[]
}

type Jp5Prop =
  | { kind: 'str'; value: string }
  | { kind: 'rich_text'; value: string }
  | { kind: 'element'; ref: number }
  | { kind: 'elements'; refs: number[] }
  | { kind: 'other' }

const MSG_DOM_DATA = 0
const MSG_DOM_READY = 1
const MSG_ACTION = 2

const PROP_STR = 0
const PROP_INT = 1
const PROP_MODS = 3
const PROP_ID = 4
const PROP_F64 = 5
const PROP_BOOL = 6
const PROP_ELEMENT = 7
const PROP_ELEMENTS = 8
const PROP_ENUM = 10
const PROP_URL = 11
const PROP_RICH_TEXT = 12
const PROP_NOT_FOUND = 13
const PROP_DATE = 14
const PROP_SCRIBE = 15
const PROP_BAG = 16
const PROP_STR_DICT = 17
const PROP_ATOM = 18
const PROP_ACTION = 19
const PROP_LIST = 21
const PROP_PREDICATE = 22
const PROP_FEED = 24
const PROP_CONDITIONAL_MODS = 25
const PROP_STR_LIST = 26
const PROP_INT_LIST = 27
const PROP_F64_LIST = 28
const PROP_BOOL_LIST = 29
const PROP_FORM = 30
const PROP_SUBATOM = 31

const utf8 = new TextDecoder('utf-8', { fatal: false })

class Reader {
  private readonly view: DataView
  private offset = 0

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  u8(): number {
    if (this.offset + 1 > this.bytes.length) throw new RangeError('eof')
    return this.view.getUint8(this.offset++)
  }

  bool(): boolean {
    return this.u8() !== 0
  }

  i16(): number {
    if (this.offset + 2 > this.bytes.length) throw new RangeError('eof')
    const v = this.view.getInt16(this.offset, true)
    this.offset += 2
    return v
  }

  i32(): number {
    if (this.offset + 4 > this.bytes.length) throw new RangeError('eof')
    const v = this.view.getInt32(this.offset, true)
    this.offset += 4
    return v
  }

  skip(n: number): void {
    if (n < 0 || this.offset + n > this.bytes.length) throw new RangeError('eof')
    this.offset += n
  }

  uint(): number {
    let result = 0
    let shift = 0
    for (let i = 0; i < 10; i++) {
      const b = this.u8()
      result += shift < 28 ? (b & 0x7f) << shift : (b & 0x7f) * 2 ** shift
      if ((b & 0x80) === 0) return result
      shift += 7
    }
    throw new RangeError('varint overflow')
  }

  str(): string {
    const len = this.uint()
    if (len < 0 || this.offset + len > this.bytes.length) throw new RangeError('eof')
    const out = utf8.decode(this.bytes.subarray(this.offset, this.offset + len))
    this.offset += len
    return out
  }
}

function skipAtomRef(r: Reader): void {
  const kind = r.u8()
  switch (kind) {
    case 0: // atom
      r.skip(8)
      return
    case 4: // atom_with_root
      r.skip(8)
      r.uint()
      return
    case 1: // bag_key
      r.i16()
      r.uint()
      return
    case 2: // str_key
    case 3: // url_param
    case 7: // form_field
    case 8: // form_field_error
      r.str()
      r.uint()
      return
    case 5: // transforming_str_to_int
    case 6: // transforming_int_to_str
    case 9: // form_submission_status
    case 10: // form_submit_url
    case 11: // form_values
      r.uint()
      return
    default:
      throw new Error(`unknown atom ref ${kind}`)
  }
}

function skipPredicate(r: Reader, depth = 0): void {
  if (depth > 32) throw new Error('predicate depth')
  const kind = r.u8()
  switch (kind) {
    case 0: // null
    case 15: // not_null
      skipAtomRef(r)
      return
    case 1: // is
    case 2: // is_not
    case 5: // gt
    case 6: // gte
    case 7: // lt
    case 8: // lte
      skipAtomRef(r)
      r.uint()
      return
    case 3: // in
    case 4: // not_in
      skipAtomRef(r)
      for (let i = r.uint(); i > 0; i--) r.uint()
      return
    case 9: // starts_with
    case 10: // ends_with
    case 11: // includes
      skipAtomRef(r)
      r.str()
      return
    case 12: // and
    case 13: // or
      skipPredicate(r, depth + 1)
      skipPredicate(r, depth + 1)
      return
    case 14: // not
      skipPredicate(r, depth + 1)
      return
    default:
      throw new Error(`unknown predicate ${kind}`)
  }
}

function skipChange(r: Reader): void {
  const kind = r.u8()
  switch (kind) {
    case 0: // null
      skipAtomRef(r)
      return
    case 1: // set
    case 5: // list_remove
    case 7: // merge_bag
    case 8: // merge_str_dict
      skipAtomRef(r)
      r.uint()
      return
    case 2: // inc
      skipAtomRef(r)
      r.i16()
      return
    case 3: // str_append
      skipAtomRef(r)
      r.str()
      return
    case 4: // list_insert
      skipAtomRef(r)
      r.uint()
      if (r.bool()) r.i16()
      return
    case 6: // toggle
      skipAtomRef(r)
      if (r.bool()) {
        r.uint()
        r.uint()
      }
      return
    default:
      throw new Error(`unknown change ${kind}`)
  }
}

function skipNavigate(r: Reader): void {
  const kind = r.u8()
  switch (kind) {
    case 0: // page
    case 9: // page_reset_to
      r.uint()
      if (r.bool()) r.uint()
      r.bool()
      return
    case 1: // page_post
      r.uint()
      if (r.bool()) r.uint()
      if (r.bool()) r.uint()
      r.bool()
      return
    case 2: // dismiss
    case 3: // back
    case 4: // back_root
    case 5: // scroll_top
    case 6: // scroll_bottom
      return
    case 7: // scroll_id
    case 8: // link
      r.uint()
      return
    default:
      throw new Error(`unknown navigate ${kind}`)
  }
}

function skipAction(r: Reader, depth = 0): void {
  if (depth > 32) throw new Error('action depth')
  const kind = r.u8()
  switch (kind) {
    case 0: // change
      skipChange(r)
      return
    case 1: // confirm
      r.uint()
      skipAction(r, depth + 1)
      if (r.bool()) skipAction(r, depth + 1)
      return
    case 2: // multi
      for (let i = r.uint(); i > 0; i--) skipAction(r, depth + 1)
      return
    case 3: // post_request
      r.uint()
      r.uint()
      if (r.bool()) skipAction(r, depth + 1)
      if (r.bool()) skipAction(r, depth + 1)
      if (r.bool()) skipAction(r, depth + 1)
      return
    case 4: // haptic
      skipAction(r, depth + 1)
      r.i16()
      return
    case 5: // present
      r.uint()
      r.u8()
      return
    case 6: // navigate
      skipNavigate(r)
      return
    case 7: // refresh
      r.u8()
      if (r.bool()) r.skip(8)
      return
    case 8: // cache_clear
      r.str()
      return
    case 9: // prefetch
      for (let i = r.uint(); i > 0; i--) r.str()
      r.u8()
      return
    case 10: // scribe
      r.str()
      r.uint()
      return
    case 11: // system
      r.u8()
      r.uint()
      return
    case 12: // delayed
      skipAction(r, depth + 1)
      r.i16()
      return
    case 13: // auth
      r.str()
      r.str()
      r.str()
      return
    case 14: // alert
      r.str()
      if (r.bool()) r.str()
      return
    case 15: // form_submit
    case 17: // form_validate
      r.uint()
      r.uint()
      return
    case 16: // form_reset
      r.uint()
      for (let i = r.uint(); i > 0; i--) r.str()
      return
    case 18: // form_set_focus
      r.uint()
      r.str()
      return
    case 19: // present_rotatable
      r.uint()
      r.u8()
      r.bool()
      return
    case 20: // present_sheet
      r.uint()
      r.uint()
      r.str()
      return
    case 21: // present_toast
      r.uint()
      r.i16()
      r.bool()
      return
    default:
      throw new Error(`unknown action ${kind}`)
  }
}

function skipMods(r: Reader): void {
  for (let i = r.uint(); i > 0; i--) {
    for (let j = r.uint(); j > 0; j--) r.i32()
  }
}

function readProp(r: Reader): Jp5Prop {
  const kind = r.u8()
  switch (kind) {
    case PROP_STR:
      return { kind: 'str', value: r.str() }
    case PROP_INT:
      r.i32()
      return { kind: 'other' }
    case PROP_MODS:
      skipMods(r)
      return { kind: 'other' }
    case PROP_CONDITIONAL_MODS:
      for (let i = r.uint(); i > 0; i--) {
        skipMods(r)
        skipPredicate(r)
      }
      return { kind: 'other' }
    case PROP_ID:
    case PROP_DATE:
    case PROP_F64:
      r.skip(8)
      return { kind: 'other' }
    case PROP_BOOL:
      r.bool()
      return { kind: 'other' }
    case PROP_ELEMENT:
      return { kind: 'element', ref: r.uint() }
    case PROP_ELEMENTS: {
      const len = r.uint()
      const refs: number[] = []
      for (let i = 0; i < len; i++) refs.push(r.uint())
      return { kind: 'elements', refs }
    }
    case PROP_ENUM:
    case PROP_SCRIBE:
      r.uint()
      return { kind: 'other' }
    case PROP_URL:
      r.str()
      return { kind: 'other' }
    case PROP_RICH_TEXT: {
      const len = r.uint()
      const parts: string[] = []
      for (let i = 0; i < len; i++) {
        r.u8()
        parts.push(r.str())
        if (r.bool()) r.str()
      }
      return { kind: 'rich_text', value: parts.join('') }
    }
    case PROP_BAG:
      for (let i = r.uint(); i > 0; i--) {
        r.i16()
        r.uint()
      }
      return { kind: 'other' }
    case PROP_STR_DICT:
      for (let i = r.uint(); i > 0; i--) {
        r.str()
        r.str()
      }
      return { kind: 'other' }
    case PROP_ATOM:
      skipAtomRef(r)
      r.uint()
      r.bool()
      return { kind: 'other' }
    case PROP_SUBATOM:
      skipAtomRef(r)
      return { kind: 'other' }
    case PROP_ACTION:
      skipAction(r)
      return { kind: 'other' }
    case PROP_LIST:
    case PROP_FEED:
      for (let i = r.uint(); i > 0; i--) r.uint()
      return { kind: 'other' }
    case PROP_PREDICATE:
      skipPredicate(r)
      return { kind: 'other' }
    case PROP_STR_LIST:
      for (let i = r.uint(); i > 0; i--) r.str()
      return { kind: 'other' }
    case PROP_INT_LIST:
      for (let i = r.uint(); i > 0; i--) r.i32()
      return { kind: 'other' }
    case PROP_F64_LIST:
      for (let i = r.uint(); i > 0; i--) r.skip(8)
      return { kind: 'other' }
    case PROP_BOOL_LIST:
      for (let i = r.uint(); i > 0; i--) r.bool()
      return { kind: 'other' }
    case PROP_FORM:
      r.str()
      for (let i = r.uint(); i > 0; i--) {
        r.str()
        r.str()
      }
      for (let i = r.uint(); i > 0; i--) {
        r.str()
        r.str()
      }
      r.str()
      r.u8()
      return { kind: 'other' }
    case PROP_NOT_FOUND:
      return { kind: 'other' }
    default:
      throw new Error(`unknown prop ${kind}`)
  }
}

function readElement(r: Reader): Jp5Element {
  const type = r.i16()
  const propCount = r.uint()
  const props = new Map<number, number>()
  for (let i = 0; i < propCount; i++) {
    const key = r.i16()
    props.set(key, r.uint())
  }
  const childCount = r.uint()
  const children: number[] = []
  for (let i = 0; i < childCount; i++) children.push(r.uint())
  if (r.bool()) r.skip(8) // optional id
  if (r.bool()) r.uint() // optional extend
  return { type, props, children }
}

/**
 * 按 JP-5 渲染树顺序提取页面可见文本节点。
 * 忽略挂在 action 里的帮助弹窗内容，只输出主渲染树（children 与 element/elements 属性）的文字。
 */
export function decodeJetfuelTexts(payload: ArrayBuffer | Uint8Array): string[] | null {
  try {
    const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload)
    if (bytes.length < 8) return null

    const els: Record<number, Jp5Element> = {}
    const props: Record<number, Jp5Prop> = {}
    let rootRef: number | null = null
    let frameCount = 0

    let offset = 0
    while (bytes.length - offset > 4) {
      const frameLen = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true)
      if (frameLen === 0 || bytes.length - offset < frameLen + 4) return null
      const frame = bytes.subarray(offset + 4, offset + 4 + frameLen)
      offset += 4 + frameLen
      frameCount++

      const r = new Reader(frame)
      const msgKind = r.u8()
      if (msgKind === MSG_DOM_DATA) {
        const elCount = r.uint()
        for (let i = 0; i < elCount; i++) els[i] = readElement(r)
        const propCount = r.uint()
        for (let i = 0; i < propCount; i++) props[i] = readProp(r)
        r.i32() // ts
      } else if (msgKind === MSG_DOM_READY) {
        rootRef = r.uint()
        if (r.bool()) r.i32() // optional t
      } else if (msgKind === MSG_ACTION) {
        skipAction(r)
      } else {
        return null
      }
    }

    if (frameCount === 0 || offset !== bytes.length || rootRef === null || !els[rootRef]) return null

    const texts: string[] = []
    const visited = new Set<number>()
    const visit = (ref: number) => {
      if (visited.has(ref)) return
      const el = els[ref]
      if (!el) return
      visited.add(ref)
      for (const propRef of el.props.values()) {
        const prop = props[propRef]
        if (!prop) continue
        if (prop.kind === 'str' || prop.kind === 'rich_text') {
          const trimmed = prop.value.trim()
          if (trimmed) texts.push(trimmed)
        } else if (prop.kind === 'element') {
          visit(prop.ref)
        } else if (prop.kind === 'elements') {
          for (const childRef of prop.refs) visit(childRef)
        }
      }
      for (const childRef of el.children) visit(childRef)
    }

    visit(rootRef)
    return texts.length ? texts : null
  } catch {
    return null
  }
}
