import crypto from "node:crypto";
import { Readable } from "node:stream";
import zlib from "node:zlib";

export interface TarEntry {
  name: string;
  content: Buffer;
  mtime?: Date;
}

const ASCII_PRINTABLE_REGEX = /^[\x20-\x7e]+$/;

function writeOctal(buf: Buffer, offset: number, length: number, value: number) {
  const str = value.toString(8).padStart(length - 1, "0");
  buf.write(str.slice(-(length - 1)), offset, length - 1, "ascii");
  buf[offset + length - 1] = 0;
}

function sliceUtf8Bytes(input: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (Buffer.byteLength(input, "utf8") <= maxBytes) return input;
  let out = "";
  let bytes = 0;
  for (const ch of input) {
    const len = Buffer.byteLength(ch, "utf8");
    if (bytes + len > maxBytes) break;
    out += ch;
    bytes += len;
  }
  return out;
}

function splitUstarPath(
  cleanName: string,
): { prefix: string; name: string; lossless: boolean } {
  const isAscii = ASCII_PRINTABLE_REGEX.test(cleanName);
  const fullBytes = Buffer.byteLength(cleanName, "utf8");
  if (isAscii && fullBytes <= 100) {
    return { prefix: "", name: cleanName, lossless: true };
  }

  // Try splitting on a '/' boundary so dirPart <= 155 bytes and basePart <= 100 bytes.
  let splitIdx = cleanName.lastIndexOf("/");
  while (splitIdx > 0) {
    const dirPart = cleanName.slice(0, splitIdx);
    const basePart = cleanName.slice(splitIdx + 1);
    if (
      basePart.length > 0 &&
      Buffer.byteLength(dirPart, "utf8") <= 155 &&
      Buffer.byteLength(basePart, "utf8") <= 100
    ) {
      return { prefix: dirPart, name: basePart, lossless: isAscii };
    }
    splitIdx = cleanName.lastIndexOf("/", splitIdx - 1);
  }

  // Needs PAX extended header; generate a deterministic collision-free USTAR fallback.
  const hash = crypto
    .createHash("sha256")
    .update(cleanName)
    .digest("hex")
    .slice(0, 8);
  const lastSlash = cleanName.lastIndexOf("/");
  const rawDir = lastSlash > 0 ? cleanName.slice(0, lastSlash) : "";
  const rawBase = lastSlash > 0 ? cleanName.slice(lastSlash + 1) : cleanName;
  const dot = rawBase.lastIndexOf(".");
  const ext = dot > 0 && rawBase.length - dot <= 12 ? rawBase.slice(dot) : "";
  const stem = ext ? rawBase.slice(0, dot) : rawBase;
  const suffix = `-${hash}${ext}`;
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  const maxStemBytes = Math.max(1, 100 - suffixBytes);
  const safeStem = sliceUtf8Bytes(stem, maxStemBytes).replace(/-+$/, "") || "file";
  const safeBase = `${safeStem}${suffix}`;
  const safeDir =
    rawDir && Buffer.byteLength(rawDir, "utf8") <= 155 ? rawDir : "";

  return {
    prefix: safeDir,
    name: sliceUtf8Bytes(safeBase, 100),
    lossless: false,
  };
}

function buildPaxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  const bodyBytes = Buffer.byteLength(body, "utf8");
  let totalLen = bodyBytes + String(bodyBytes).length;
  while (Buffer.byteLength(`${totalLen}${body}`, "utf8") !== totalLen) {
    totalLen = Buffer.byteLength(`${totalLen}${body}`, "utf8");
  }
  return Buffer.from(`${totalLen}${body}`, "utf8");
}

function buildUstarHeader(
  ustarPrefix: string,
  ustarName: string,
  size: number,
  mtimeSeconds: number,
  typeFlag = "0",
): Buffer {
  const header = Buffer.alloc(512, 0);
  Buffer.from(ustarName, "utf8").copy(header, 0, 0, 100);
  if (ustarPrefix) {
    Buffer.from(ustarPrefix, "utf8").copy(header, 345, 0, 155);
  }

  writeOctal(header, 100, 8, 0o644); // mode
  writeOctal(header, 108, 8, 0); // uid
  writeOctal(header, 116, 8, 0); // gid
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, Math.max(0, Math.floor(mtimeSeconds)));
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header.write(typeFlag, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");

  let checksum = 0;
  for (let i = 0; i < 512; i += 1) {
    checksum += header[i]!;
  }
  const chkStr = checksum.toString(8).padStart(6, "0");
  header.write(chkStr, 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function* iterateTarBlocks(entries: Iterable<TarEntry>): Generator<Buffer> {
  const seenPaths = new Set<string>();
  let entryIndex = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, "");
    if (!cleanName) {
      throw new Error("Tar archive entry path cannot be empty");
    }
    if (seenPaths.has(cleanName)) {
      throw new Error(`Duplicate tar archive entry path: ${cleanName}`);
    }
    seenPaths.add(cleanName);
    entryIndex += 1;

    const mtime = Math.floor((entry.mtime ?? new Date()).getTime() / 1000);
    const split = splitUstarPath(cleanName);

    if (!split.lossless) {
      const paxPayload = buildPaxRecord("path", cleanName);
      const paxHash = crypto
        .createHash("sha256")
        .update(`${entryIndex}:${cleanName}`)
        .digest("hex")
        .slice(0, 12);
      yield buildUstarHeader(
        "",
        `PaxHeaders.0/${paxHash}`,
        paxPayload.length,
        mtime,
        "x",
      );
      yield paxPayload;
      const paxRemainder = paxPayload.length % 512;
      if (paxRemainder !== 0) {
        yield Buffer.alloc(512 - paxRemainder, 0);
      }
    }

    yield buildUstarHeader(
      split.prefix,
      split.name,
      entry.content.length,
      mtime,
      "0",
    );
    yield entry.content;
    const remainder = entry.content.length % 512;
    if (remainder !== 0) {
      yield Buffer.alloc(512 - remainder, 0);
    }
  }

  // End-of-archive marker: two 512-byte zero blocks
  yield Buffer.alloc(1024, 0);
}

export function createTarGzBuffer(entries: Iterable<TarEntry>): Buffer {
  const chunks: Buffer[] = [];
  for (const block of iterateTarBlocks(entries)) {
    chunks.push(block);
  }
  return zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
}

/**
 * Streams tar blocks through async zlib gzip so large exports do not buffer
 * the full uncompressed archive or block the Node.js event loop.
 */
export function createTarGzStream(entries: Iterable<TarEntry>): Readable {
  const tarStream = Readable.from(iterateTarBlocks(entries));
  const gzip = zlib.createGzip({ level: 6 });
  tarStream.on("error", (err) => gzip.destroy(err));
  return tarStream.pipe(gzip);
}
