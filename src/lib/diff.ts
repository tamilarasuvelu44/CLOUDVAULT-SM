export type DiffLineType = 'unchanged' | 'added' | 'removed' | 'modified';

export interface DiffLine {
  type: DiffLineType;
  oldLineNo: number | null;
  newLineNo: number | null;
  oldText?: string;
  newText?: string;
  text: string;
}

export interface DiffResult {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
}

/**
 * Pure TypeScript LCS line-level diff engine with modified-line pairing.
 * Bounded to keep memory and CPU low on 8 GB RAM machines.
 */
export function computeLineDiff(oldText: string, newText: string, maxLines = 400): DiffResult {
  const oldLines = (oldText || '').replace(/\r\n/g, '\n').split('\n').slice(0, maxLines);
  const newLines = (newText || '').replace(/\r\n/g, '\n').split('\n').slice(0, maxLines);

  const m = oldLines.length;
  const n = newLines.length;

  // Build DP table for LCS
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const raw: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNo = 1;
  let newNo = 1;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      raw.push({ type: 'unchanged', oldLineNo: oldNo++, newLineNo: newNo++, text: oldLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'removed', oldLineNo: oldNo++, newLineNo: null, text: oldLines[i] });
      i++;
    } else {
      raw.push({ type: 'added', oldLineNo: null, newLineNo: newNo++, text: newLines[j] });
      j++;
    }
  }
  while (i < m) {
    raw.push({ type: 'removed', oldLineNo: oldNo++, newLineNo: null, text: oldLines[i++] });
  }
  while (j < n) {
    raw.push({ type: 'added', oldLineNo: null, newLineNo: newNo++, text: newLines[j++] });
  }

  // Pair adjacent removed + added lines into "modified" rows for crisp visual clarity
  const lines: DiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;

  for (let k = 0; k < raw.length; k++) {
    const curr = raw[k];
    const next = raw[k + 1];
    if (curr.type === 'removed' && next && next.type === 'added') {
      lines.push({
        type: 'modified',
        oldLineNo: curr.oldLineNo,
        newLineNo: next.newLineNo,
        oldText: curr.text,
        newText: next.text,
        text: next.text,
      });
      modifiedCount++;
      k++;
    } else {
      lines.push(curr);
      if (curr.type === 'added') addedCount++;
      else if (curr.type === 'removed') removedCount++;
      else unchangedCount++;
    }
  }

  return { lines, addedCount, removedCount, modifiedCount, unchangedCount };
}
