/**
 * 从 MPEG-TS 分片里剥出裸 ADTS AAC，以便浏览器 decodeAudioData 解码转 WAV。
 */

const TS_PACKET_SIZE = 188
const TS_SYNC_BYTE = 0x47
const NULL_PID = 0x1fff
const PAT_PID = 0x0000
const MAX_SAMPLING_FREQUENCY_INDEX = 12

export function isMpegTransportStream(bytes: Uint8Array): boolean {
  return bytes.length >= TS_PACKET_SIZE * 2
    && bytes[0] === TS_SYNC_BYTE
    && bytes[TS_PACKET_SIZE] === TS_SYNC_BYTE
}

function startsWithAdtsFrame(bytes: Uint8Array): boolean {
  if (bytes.length < 7) return false
  if (bytes[0] !== 0xff) return false
  if ((bytes[1] & 0xf6) !== 0xf0) return false
  return ((bytes[2] >> 2) & 0x0f) <= MAX_SAMPLING_FREQUENCY_INDEX
}

function concatenate(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.length
  }
  return output
}

export function extractAdtsAudio(source: Uint8Array): Uint8Array | null {
  if (!isMpegTransportStream(source)) return null

  const streams = new Map<number, Uint8Array[]>()
  const startedStreams = new Set<number>()

  for (
    let offset = 0;
    offset + TS_PACKET_SIZE <= source.length;
    offset += TS_PACKET_SIZE
  ) {
    const packet = source.subarray(offset, offset + TS_PACKET_SIZE)
    if (packet[0] !== TS_SYNC_BYTE) continue

    const pid = ((packet[1] & 0x1f) << 8) | packet[2]
    if (pid === PAT_PID || pid === NULL_PID) continue

    const adaptationFieldControl = (packet[3] >> 4) & 0x03
    if (adaptationFieldControl === 0 || adaptationFieldControl === 2) continue

    let payloadOffset = 4
    if (adaptationFieldControl === 3) payloadOffset += 1 + packet[4]
    if (payloadOffset >= TS_PACKET_SIZE) continue

    let payload = packet.subarray(payloadOffset)
    if ((packet[1] & 0x40) !== 0) {
      if (
        payload.length < 9
        || payload[0] !== 0x00
        || payload[1] !== 0x00
        || payload[2] !== 0x01
      ) {
        continue
      }
      payload = payload.subarray(9 + payload[8])
      startedStreams.add(pid)
    } else if (!startedStreams.has(pid)) {
      continue
    }

    if (payload.length === 0) continue
    const chunks = streams.get(pid)
    if (chunks) {
      chunks.push(payload)
    } else {
      streams.set(pid, [payload])
    }
  }

  for (const chunks of streams.values()) {
    if (startsWithAdtsFrame(chunks[0])) return concatenate(chunks)
  }
  return null
}
