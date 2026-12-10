import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Precomputed IEEE 802.3 CRC32 lookup table for PNG chunk verification and generation.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Computes CRC32 over chunk type + chunk data buffers.
 */
export function crc32(typeBuffer, dataBuffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < typeBuffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ typeBuffer[i]) & 0xff] ^ (crc >>> 8);
  }
  for (let i = 0; i < dataBuffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ dataBuffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Validates whether a buffer starts with the standard 8-byte PNG signature.
 */
export function isPngBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return false;
  return buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}

/** Validates PNG framing and checksums without decoding image pixels or metadata. */
export function validatePngBuffer(buffer) {
  if (!isPngBuffer(buffer)) throw new Error('Invalid PNG signature.');
  let offset = 8;
  let chunks = 0;
  let hasImageData = false;
  while (offset + 12 <= buffer.length) {
    if (++chunks > 10000) throw new Error('PNG contains too many chunks.');
    const length = buffer.readUInt32BE(offset);
    const typeBuffer = buffer.subarray(offset + 4, offset + 8);
    const type = typeBuffer.toString('ascii');
    const end = offset + 8 + length;
    if (end + 4 > buffer.length) throw new Error('Truncated PNG chunk.');
    const data = buffer.subarray(offset + 8, end);
    if (chunks === 1 && (type !== 'IHDR' || length !== 13 || !data.readUInt32BE(0) || !data.readUInt32BE(4))) {
      throw new Error('Invalid PNG header.');
    }
    if (crc32(typeBuffer, data) !== buffer.readUInt32BE(end)) throw new Error('PNG checksum verification failed.');
    if (type === 'IDAT') hasImageData = true;
    offset = end + 4;
    if (type === 'IEND') {
      if (length !== 0 || offset !== buffer.length || !hasImageData) throw new Error('Invalid PNG end chunk.');
      return;
    }
  }
  throw new Error('PNG end chunk is missing.');
}

/**
 * Parses a PNG buffer into an array of chunks: { type, data, crc }.
 */
export function extractPngChunks(buffer) {
  if (!isPngBuffer(buffer)) {
    throw new Error('Invalid PNG signature');
  }

  const chunks = [];
  let offset = 8;

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd + 4 > buffer.length) {
      break;
    }

    const data = buffer.subarray(dataStart, dataEnd);
    const crc = buffer.readUInt32BE(dataEnd);

    chunks.push({ type, data, crc });
    offset = dataEnd + 4;

    if (type === 'IEND') {
      break;
    }
  }

  return chunks;
}

/**
 * Encodes an array of PNG chunks ({ type, data }) back into a valid PNG Buffer with fresh CRC32.
 */
export function encodePngChunks(chunks) {
  let totalSize = 8;
  for (const chunk of chunks) {
    totalSize += 12 + chunk.data.length;
  }

  const out = Buffer.allocUnsafe(totalSize);
  PNG_SIGNATURE.copy(out, 0);
  let offset = 8;

  for (const chunk of chunks) {
    const typeBuf = Buffer.from(chunk.type, 'ascii');
    const dataBuf = Buffer.isBuffer(chunk.data)
      ? chunk.data
      : Buffer.from(chunk.data);

    out.writeUInt32BE(dataBuf.length, offset);
    typeBuf.copy(out, offset + 4);
    dataBuf.copy(out, offset + 8);

    const chunkCrc = crc32(typeBuf, dataBuf);
    out.writeUInt32BE(chunkCrc, offset + 8 + dataBuf.length);

    offset += 12 + dataBuf.length;
  }

  return out;
}

/**
 * Decodes a tEXt, zTXt, or iTXt PNG chunk into { keyword, text }.
 */
export function decodeTextChunk(chunk) {
  const { type, data } = chunk;

  if (type === 'tEXt') {
    const nulIndex = data.indexOf(0);
    if (nulIndex === -1) return null;
    const keyword = data.toString('latin1', 0, nulIndex);
    const text = data.toString('latin1', nulIndex + 1);
    return { keyword, text };
  }

  if (type === 'zTXt') {
    const nulIndex = data.indexOf(0);
    if (nulIndex === -1 || nulIndex + 2 > data.length) return null;
    const keyword = data.toString('latin1', 0, nulIndex);
    const compressionMethod = data[nulIndex + 1];
    if (compressionMethod !== 0) return null;
    try {
      const inflated = zlib.inflateSync(data.subarray(nulIndex + 2));
      return { keyword, text: inflated.toString('utf8') };
    } catch {
      return null;
    }
  }

  if (type === 'iTXt') {
    const nulIndex = data.indexOf(0);
    if (nulIndex === -1 || nulIndex + 3 > data.length) return null;
    const keyword = data.toString('utf8', 0, nulIndex);
    const compressionFlag = data[nulIndex + 1];
    const compressionMethod = data[nulIndex + 2];

    let cursor = nulIndex + 3;
    const langEnd = data.indexOf(0, cursor);
    if (langEnd === -1) return null;
    cursor = langEnd + 1;

    const transEnd = data.indexOf(0, cursor);
    if (transEnd === -1) return null;
    cursor = transEnd + 1;

    const payload = data.subarray(cursor);
    if (compressionFlag === 1 && compressionMethod === 0) {
      try {
        const inflated = zlib.inflateSync(payload);
        return { keyword, text: inflated.toString('utf8') };
      } catch {
        return null;
      }
    }
    return { keyword, text: payload.toString('utf8') };
  }

  return null;
}

/**
 * Creates a tEXt chunk object { type: 'tEXt', data } for a keyword and string payload.
 */
export function createTextChunk(keyword, text) {
  const keyBuf = Buffer.from(keyword, 'latin1');
  const valBuf = Buffer.from(text, 'latin1');
  const data = Buffer.concat([keyBuf, Buffer.from([0]), valBuf]);
  return { type: 'tEXt', data };
}
