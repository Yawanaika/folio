import zlib from "node:zlib";

export interface TarEntry {
  name: string;
  content: Buffer;
  mtime?: Date;
}

function writeOctal(buf: Buffer, offset: number, length: number, value: number) {
  const str = value.toString(8).padStart(length - 1, "0");
  buf.write(str.slice(-(length - 1)), offset, length - 1, "ascii");
  buf[offset + length - 1] = 0;
}

function buildUstarHeader(
  name: string,
  size: number,
  mtimeSeconds: number,
  typeFlag = "0",
): Buffer {
  const header = Buffer.alloc(512, 0);
  const nameBytes = Buffer.from(name, "utf8");
  if (nameBytes.length <= 100) {
    nameBytes.copy(header, 0);
  } else {
    // Split on slash into ustar prefix (155 bytes) + name (100 bytes), preserving extension.
    const slash = name.lastIndexOf("/");
    const dirPart = slash > 0 ? name.slice(0, slash) : "";
    const basePart = slash > 0 ? name.slice(slash + 1) : name;
    const dot = basePart.lastIndexOf(".");
    const ext = dot > 0 && basePart.length - dot <= 12 ? basePart.slice(dot) : "";
    const stem = ext ? basePart.slice(0, dot) : basePart;
    const maxStemBytes = 100 - Buffer.byteLength(ext, "utf8");
    const safeBase =
      Buffer.byteLength(basePart, "utf8") <= 100
        ? basePart
        : `${Buffer.from(stem, "utf8").subarray(0, Math.max(1, maxStemBytes)).toString("utf8")}${ext}`;

    if (dirPart && Buffer.byteLength(dirPart, "utf8") <= 155) {
      Buffer.from(dirPart, "utf8").copy(header, 345, 0, 155);
      Buffer.from(safeBase, "utf8").copy(header, 0, 0, 100);
    } else {
      Buffer.from(safeBase, "utf8").copy(header, 0, 0, 100);
    }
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

export function createTarGzBuffer(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, "");
    const mtime = Math.floor((entry.mtime ?? new Date()).getTime() / 1000);
    chunks.push(buildUstarHeader(cleanName, entry.content.length, mtime));
    chunks.push(entry.content);
    const remainder = entry.content.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  // End-of-archive marker: two 512-byte zero blocks
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
}
