import zlib from 'node:zlib';
import { crc32, isPngBuffer } from './pngCodec.js';
import { COMFY_PNG_LIMIT, COMFY_METADATA_LIMIT, validateComfyWorkflow } from '../../src/core/comfyui/workflow.js';

export function importComfyPng(buffer, filename = 'workflow.png') {
  if (!Buffer.isBuffer(buffer) || buffer.length > COMFY_PNG_LIMIT) throw new Error('PNG files must be no larger than 20 MB.');
  if (!isPngBuffer(buffer)) throw new Error('Invalid PNG signature. Import an original ComfyUI PNG.');
  const metadata = {};
  let offset = 8;
  let ended = false;
  let metadataBytes = 0;
  let chunks = 0;
  while (offset + 12 <= buffer.length) {
    if (++chunks > 10000) throw new Error('PNG contains too many chunks.');
    const length = buffer.readUInt32BE(offset);
    const typeBuffer = buffer.subarray(offset + 4, offset + 8);
    const type = typeBuffer.toString('ascii');
    const end = offset + 8 + length;
    if (end + 4 > buffer.length) throw new Error('Truncated PNG chunk.');
    const data = buffer.subarray(offset + 8, end);
    if (chunks === 1 && (type !== 'IHDR' || length !== 13)) throw new Error('Invalid PNG header.');
    if (crc32(typeBuffer, data) !== buffer.readUInt32BE(end)) throw new Error('PNG checksum verification failed.');
    if (['tEXt', 'zTXt', 'iTXt'].includes(type)) {
      metadataBytes += length;
      if (metadataBytes > COMFY_METADATA_LIMIT) throw new Error('PNG metadata exceeds the 8 MB limit.');
      const nul = data.indexOf(0);
      const key = data.toString('latin1', 0, Math.max(0, nul));
      if (['prompt', 'workflow'].includes(key)) {
        if (Object.hasOwn(metadata, key)) throw new Error('Duplicate ComfyUI metadata.');
        let payload = data.subarray(nul + 1);
        let compressed = false;
        if (type === 'zTXt') {
          if (payload[0] !== 0) throw new Error('Invalid PNG text compression.');
          payload = payload.subarray(1);
          compressed = true;
        } else if (type === 'iTXt') {
          if (![0, 1].includes(payload[0]) || payload[1] !== 0) throw new Error('Invalid PNG international text.');
          compressed = payload[0] === 1;
          let cursor = 2;
          for (let i = 0; i < 2; i += 1) {
            const separator = payload.indexOf(0, cursor);
            if (separator < 0) throw new Error('Invalid PNG international text.');
            cursor = separator + 1;
          }
          payload = payload.subarray(cursor);
        }
        if (compressed) {
          try { payload = zlib.inflateSync(payload, { maxOutputLength: COMFY_METADATA_LIMIT }); }
          catch { throw new Error('Invalid or oversized compressed PNG metadata.'); }
        }
        metadataBytes += payload.length;
        if (metadataBytes > COMFY_METADATA_LIMIT) throw new Error('Decoded PNG metadata exceeds the 8 MB limit.');
        try { metadata[key] = JSON.parse(payload.toString('utf8')); }
        catch { throw new Error(`Invalid JSON in ComfyUI ${key} metadata.`); }
      }
    }
    offset = end + 4;
    if (type === 'IEND') {
      if (length !== 0 || offset !== buffer.length) throw new Error('Invalid PNG end chunk.');
      ended = true;
      break;
    }
  }
  if (!ended) throw new Error('PNG end chunk is missing.');
  const graph = validateComfyWorkflow(metadata);
  return { ...graph, filename: String(filename).split(/[\\/]/).pop().slice(0, 200), importedAt: new Date().toISOString() };
}