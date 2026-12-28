export interface DiffLine {
  type: "equal" | "add" | "del";
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
}

/**
 * Lightweight line-level diff using Myers/LCS with common prefix/suffix
 * trimming and a safe quadratic cap for very large documents.
 */
export function computeLineDiff(
  beforeText: string,
  afterText: string,
): LineDiffResult {
  const oldLines = beforeText.replace(/\r\n/g, "\n").split("\n");
  const newLines = afterText.replace(/\r\n/g, "\n").split("\n");

  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start += 1;
  }

  let endOld = oldLines.length - 1;
  let endNew = newLines.length - 1;
  while (
    endOld >= start &&
    endNew >= start &&
    oldLines[endOld] === newLines[endNew]
  ) {
    endOld -= 1;
    endNew -= 1;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < start; i += 1) {
    out.push({
      type: "equal",
      text: oldLines[i]!,
      oldLine: i + 1,
      newLine: i + 1,
    });
  }

  const midOld = oldLines.slice(start, endOld + 1);
  const midNew = newLines.slice(start, endNew + 1);
  let added = 0;
  let removed = 0;

  // Guard memory for huge diffs (> 250_000 DP cells)
  if (midOld.length * midNew.length > 250_000) {
    for (let i = 0; i < midOld.length; i += 1) {
      out.push({ type: "del", text: midOld[i]!, oldLine: start + i + 1 });
      removed += 1;
    }
    for (let j = 0; j < midNew.length; j += 1) {
      out.push({ type: "add", text: midNew[j]!, newLine: start + j + 1 });
      added += 1;
    }
  } else {
    const m = midOld.length;
    const n = midNew.length;
    const dp = new Uint32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i -= 1) {
      const a = midOld[i];
      for (let j = n - 1; j >= 0; j -= 1) {
        if (a === midNew[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)]! + 1;
        } else {
          const down = dp[(i + 1) * stride + j]!;
          const right = dp[i * stride + (j + 1)]!;
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        out.push({
          type: "equal",
          text: midOld[i]!,
          oldLine: start + i + 1,
          newLine: start + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
        out.push({ type: "del", text: midOld[i]!, oldLine: start + i + 1 });
        removed += 1;
        i += 1;
      } else {
        out.push({ type: "add", text: midNew[j]!, newLine: start + j + 1 });
        added += 1;
        j += 1;
      }
    }
    while (i < m) {
      out.push({ type: "del", text: midOld[i]!, oldLine: start + i + 1 });
      removed += 1;
      i += 1;
    }
    while (j < n) {
      out.push({ type: "add", text: midNew[j]!, newLine: start + j + 1 });
      added += 1;
      j += 1;
    }
  }

  const tailCount = oldLines.length - 1 - endOld;
  for (let k = 0; k < tailCount; k += 1) {
    out.push({
      type: "equal",
      text: oldLines[endOld + 1 + k]!,
      oldLine: endOld + 2 + k,
      newLine: endNew + 2 + k,
    });
  }

  return { lines: out, added, removed };
}
