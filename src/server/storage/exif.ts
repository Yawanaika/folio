/**
 * Zero-dependency, privacy-safe EXIF parser operating on raw TIFF/EXIF bytes
 * returned by `sharp(buffer).metadata().exif`.
 *
 * Strictly extracts ONLY non-identifying photographic parameters (camera make/model,
 * lens, focal length, aperture, shutter speed, ISO, and capture date). Never parses
 * GPS IFD (0x8825), device serial numbers, artist/owner names, or thumbnails.
 */
export interface SafeExifMetadata {
  camera: string;
  lens: string;
  params: string;
  takenAt: string;
  /** Combined human-readable camera + params summary ready for photo.camera */
  cameraSummary: string;
}

const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_MODIFY_DATE = 0x0132;
const TAG_EXIF_IFD_PTR = 0x8769;
const TAG_EXPOSURE_TIME = 0x829a;
const TAG_F_NUMBER = 0x829d;
const TAG_ISO = 0x8827;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_CREATE_DATE = 0x9004;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_LENS_MODEL = 0xa434;

function cleanAscii(raw: string): string {
  return raw
    .replace(/\0[\s\S]*$/, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatShutter(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds >= 1) {
    return `${Number(seconds.toFixed(1))}s`;
  }
  const denom = Math.round(1 / seconds);
  return denom > 0 ? `1/${denom}s` : "";
}

function formatAperture(fnum: number): string {
  if (!Number.isFinite(fnum) || fnum <= 0 || fnum > 128) return "";
  const rounded = Math.round(fnum * 10) / 10;
  return `f/${rounded}`;
}

function formatFocal(mm: number): string {
  if (!Number.isFinite(mm) || mm <= 0 || mm > 5000) return "";
  const rounded = Math.round(mm * 10) / 10;
  return `${rounded}mm`;
}

function formatExifDate(raw: string): string {
  const m = /^(\d{4})[:\-/.](\d{2})[:\-/.](\d{2})/.exec(raw.trim());
  if (!m) return "";
  const year = Number(m[1]);
  if (year < 1970 || year > 2100) return "";
  return `${m[1]}.${m[2]}.${m[3]}`;
}

export function extractSafeExif(
  exifBuffer: Buffer | Uint8Array | undefined | null,
): SafeExifMetadata | null {
  if (!exifBuffer || exifBuffer.length < 14) return null;
  const buf = Buffer.isBuffer(exifBuffer)
    ? exifBuffer
    : Buffer.from(exifBuffer);

  // Locate TIFF header (either at offset 0 or after 6-byte "Exif\0\0" header)
  let tiffOffset = 0;
  if (buf.subarray(0, 4).toString("ascii") === "Exif") {
    tiffOffset = 6;
  }
  if (tiffOffset + 8 > buf.length) return null;

  const endian = buf.subarray(tiffOffset, tiffOffset + 2).toString("ascii");
  const le = endian === "II";
  if (!le && endian !== "MM") return null;

  const u16 = (off: number) =>
    off + 2 <= buf.length
      ? le
        ? buf.readUInt16LE(off)
        : buf.readUInt16BE(off)
      : 0;
  const u32 = (off: number) =>
    off + 4 <= buf.length
      ? le
        ? buf.readUInt32LE(off)
        : buf.readUInt32BE(off)
      : 0;

  // TIFF magic must be 42
  if (u16(tiffOffset + 2) !== 42) return null;
  const ifd0Rel = u32(tiffOffset + 4);
  if (ifd0Rel < 8 || tiffOffset + ifd0Rel + 2 > buf.length) return null;

  const readAsciiTag = (
    count: number,
    valueOffsetField: number,
  ): string => {
    if (count <= 0 || count > 256) return "";
    if (count <= 4) {
      return cleanAscii(
        buf.subarray(valueOffsetField, valueOffsetField + count).toString("utf8"),
      );
    }
    const rel = u32(valueOffsetField);
    const start = tiffOffset + rel;
    if (start < tiffOffset || start + count > buf.length) return "";
    return cleanAscii(buf.subarray(start, start + count).toString("utf8"));
  };

  const readRational = (valueOffsetField: number): number => {
    const rel = u32(valueOffsetField);
    const start = tiffOffset + rel;
    if (start < tiffOffset || start + 8 > buf.length) return Number.NaN;
    const num = u32(start);
    const den = u32(start + 4);
    if (den === 0) return Number.NaN;
    return num / den;
  };

  const readShort = (valueOffsetField: number): number => {
    return u16(valueOffsetField);
  };

  let make = "";
  let model = "";
  let lens = "";
  let modifyDate = "";
  let originalDate = "";
  let createDate = "";
  let focalLength = Number.NaN;
  let fNumber = Number.NaN;
  let exposureTime = Number.NaN;
  let iso = 0;
  let exifIfdRel = 0;

  const parseIfd = (relOffset: number, isExifSub: boolean) => {
    const base = tiffOffset + relOffset;
    if (base + 2 > buf.length) return;
    const count = Math.min(200, u16(base));
    for (let i = 0; i < count; i += 1) {
      const entry = base + 2 + i * 12;
      if (entry + 12 > buf.length) break;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const numValues = u32(entry + 4);
      const valOff = entry + 8;

      if (!isExifSub) {
        if (tag === TAG_MAKE && type === 2) {
          make = readAsciiTag(numValues, valOff);
        } else if (tag === TAG_MODEL && type === 2) {
          model = readAsciiTag(numValues, valOff);
        } else if (tag === TAG_MODIFY_DATE && type === 2) {
          modifyDate = readAsciiTag(numValues, valOff);
        } else if (tag === TAG_EXIF_IFD_PTR && type === 4) {
          exifIfdRel = u32(valOff);
        }
      } else {
        if (tag === TAG_EXPOSURE_TIME && type === 5) {
          exposureTime = readRational(valOff);
        } else if (tag === TAG_F_NUMBER && type === 5) {
          fNumber = readRational(valOff);
        } else if (tag === TAG_ISO && type === 3) {
          iso = readShort(valOff);
        } else if (tag === TAG_DATE_TIME_ORIGINAL && type === 2) {
          originalDate = readAsciiTag(numValues, valOff);
        } else if (tag === TAG_CREATE_DATE && type === 2) {
          createDate = readAsciiTag(numValues, valOff);
        } else if (tag === TAG_FOCAL_LENGTH && type === 5) {
          focalLength = readRational(valOff);
        } else if (tag === TAG_LENS_MODEL && type === 2) {
          lens = readAsciiTag(numValues, valOff);
        }
      }
    }
  };

  parseIfd(ifd0Rel, false);
  if (exifIfdRel >= 8 && tiffOffset + exifIfdRel + 2 <= buf.length) {
    parseIfd(exifIfdRel, true);
  }

  let camera = "";
  if (make && model) {
    camera = model.toLowerCase().startsWith(make.toLowerCase())
      ? model
      : `${make} ${model}`;
  } else {
    camera = model || make;
  }

  const paramParts = [
    formatFocal(focalLength),
    formatAperture(fNumber),
    formatShutter(exposureTime),
    iso > 0 && iso <= 409600 ? `ISO ${iso}` : "",
  ].filter(Boolean);
  const params = paramParts.join(" · ");
  const takenAt =
    formatExifDate(originalDate) ||
    formatExifDate(createDate) ||
    formatExifDate(modifyDate);

  if (!camera && !lens && !params && !takenAt) return null;

  const summaryParts = [camera, lens, params].filter(Boolean);
  const cameraSummary = summaryParts.join(" · ").slice(0, 120);

  return {
    camera: camera.slice(0, 80),
    lens: lens.slice(0, 80),
    params: params.slice(0, 80),
    takenAt,
    cameraSummary,
  };
}
