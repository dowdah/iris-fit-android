import { crc32, inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHUNK_OVERHEAD = 12;
const RGBA_CHANNELS = 4;
const ADAM7_PASSES = 7;

export function validateLensPng(png, { width, height }) {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)
    || png.readUInt32BE(8) !== 13 || png.toString('latin1', 12, 16) !== 'IHDR'
    || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height
    || png[24] !== 8 || png[25] !== 6) {
    throw new Error('PNG must match the catalog dimensions and use 8-bit RGBA');
  }

  const compressed = readImageData(png);
  const interlaced = png[28] === 1;
  const pixels = width * height * RGBA_CHANNELS;
  // Adam7 rearranges the same pixels into seven passes, with at most one filter byte per row in each pass.
  const maxOutputLength = pixels + height * (interlaced ? ADAM7_PASSES : 1);

  // pngjs can stop inflating when it has enough pixels. Verify the complete zlib stream first.
  const { buffer, engine } = inflateSync(compressed, { info: true, maxOutputLength });
  if (engine.bytesWritten !== compressed.length || (!interlaced && buffer.length !== maxOutputLength)) {
    throw new Error('PNG image data does not match its dimensions');
  }

  const decoded = PNG.sync.read(png, { checkCRC: false });
  if (decoded.data.length !== pixels) throw new Error('PNG pixel data is incomplete');
}

function readImageData(png) {
  const imageData = [];
  for (let start = PNG_SIGNATURE.length; start + CHUNK_OVERHEAD <= png.length;) {
    const length = png.readUInt32BE(start);
    const dataStart = start + 8;
    const crcStart = dataStart + length;
    const end = crcStart + 4;
    if (end > png.length) throw new Error('Truncated PNG chunk');

    const kind = png.toString('latin1', start + 4, dataStart);
    if (crc32(png.subarray(start + 4, crcStart)) !== png.readUInt32BE(crcStart)) {
      throw new Error(`Invalid PNG ${kind} checksum`);
    }
    if (kind === 'IHDR' && start !== PNG_SIGNATURE.length) throw new Error('Duplicate PNG header');
    if (kind === 'IDAT') imageData.push(png.subarray(dataStart, crcStart));
    if (kind === 'IEND') {
      if (length !== 0 || end !== png.length || !imageData.length) throw new Error('Invalid PNG end chunk');
      return Buffer.concat(imageData);
    }
    start = end;
  }
  throw new Error('Missing PNG end chunk');
}
