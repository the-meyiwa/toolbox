const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeVlq(value: number): string {
  let vlq = value < 0 ? (-value << 1) + 1 : value << 1;
  let encoded = '';
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) digit |= 32;
    encoded += BASE64_CHARS[digit]!;
  } while (vlq > 0);
  return encoded;
}

function decodeVlqSegment(str: string): number[] {
  const values: number[] = [];
  let i = 0;
  while (i < str.length) {
    let result = 0;
    let shift = 0;
    let continuation = true;
    while (continuation && i < str.length) {
      const idx = BASE64_CHARS.indexOf(str[i++]!);
      if (idx < 0) break;
      continuation = (idx & 32) !== 0;
      result += (idx & 31) << shift;
      shift += 5;
    }
    const isNeg = (result & 1) === 1;
    const magnitude = result >> 1;
    values.push(isNeg ? -magnitude : magnitude);
  }
  return values;
}

export interface SourceMapV3 {
  version: 3;
  file: string;
  sources: string[];
  sourcesContent: string[];
  names: string[];
  mappings: string;
}

export interface DecodedMapping {
  genLine: number; // 1-based
  genCol: number; // 0-based
  source: string;
  srcLine: number; // 1-based
  srcCol: number; // 0-based
}

export class MultiFileSourceMapBuilder {
  private readonly sources: string[] = [];
  private readonly sourcesContent: string[] = [];
  private readonly sourceIndex = new Map<string, number>();
  private readonly lineSegments = new Map<number, Array<{ genCol: number; srcIdx: number; srcLine: number; srcCol: number }>>();

  constructor(private readonly generatedFile: string) {}

  addSource(file: string, content: string): number {
    const existing = this.sourceIndex.get(file);
    if (existing !== undefined) return existing;
    const idx = this.sources.length;
    this.sources.push(file);
    this.sourcesContent.push(content);
    this.sourceIndex.set(file, idx);
    return idx;
  }

  /**
   * Adds a source mapping.
   * @param genLine 0-based generated line index
   * @param genCol 0-based generated column
   * @param sourceFile Source file path registered via `addSource`
   * @param srcLine 0-based original source line index
   * @param srcCol 0-based original source column
   */
  addMapping(genLine: number, genCol: number, sourceFile: string, srcLine: number, srcCol: number): void {
    const srcIdx = this.sourceIndex.get(sourceFile);
    if (srcIdx === undefined) return;
    const safeGenLine = Math.max(0, genLine);
    const safeGenCol = Math.max(0, genCol);
    const safeSrcLine = Math.max(0, srcLine);
    const safeSrcCol = Math.max(0, srcCol);

    let segs = this.lineSegments.get(safeGenLine);
    if (!segs) {
      segs = [];
      this.lineSegments.set(safeGenLine, segs);
    }
    segs.push({ genCol: safeGenCol, srcIdx, srcLine: safeSrcLine, srcCol: safeSrcCol });
  }

  build(totalGenLines: number): SourceMapV3 {
    const lines: string[] = [];
    let prevSrcIdx = 0;
    let prevSrcLine = 0;
    let prevSrcCol = 0;

    for (let line = 0; line < totalGenLines; line++) {
      const segs = this.lineSegments.get(line);
      if (!segs || segs.length === 0) {
        lines.push('');
        continue;
      }
      segs.sort((a, b) => a.genCol - b.genCol);
      let prevGenCol = 0;
      const encodedSegs: string[] = [];
      for (const seg of segs) {
        const chunk =
          encodeVlq(seg.genCol - prevGenCol) +
          encodeVlq(seg.srcIdx - prevSrcIdx) +
          encodeVlq(seg.srcLine - prevSrcLine) +
          encodeVlq(seg.srcCol - prevSrcCol);
        encodedSegs.push(chunk);
        prevGenCol = seg.genCol;
        prevSrcIdx = seg.srcIdx;
        prevSrcLine = seg.srcLine;
        prevSrcCol = seg.srcCol;
      }
      lines.push(encodedSegs.join(','));
    }

    return {
      version: 3,
      file: this.generatedFile,
      sources: [...this.sources],
      sourcesContent: [...this.sourcesContent],
      names: [],
      mappings: lines.join(';'),
    };
  }
}

export function decodeSourceMap(map: SourceMapV3): DecodedMapping[] {
  const out: DecodedMapping[] = [];
  const lineStrings = map.mappings.split(';');
  let srcIdx = 0;
  let srcLine = 0;
  let srcCol = 0;

  for (let genLine = 0; genLine < lineStrings.length; genLine++) {
    const lineStr = lineStrings[genLine]!;
    if (!lineStr) continue;
    let genCol = 0;
    for (const seg of lineStr.split(',')) {
      if (!seg) continue;
      const fields = decodeVlqSegment(seg);
      if (fields.length < 4) continue;
      genCol += fields[0]!;
      srcIdx += fields[1]!;
      srcLine += fields[2]!;
      srcCol += fields[3]!;
      out.push({
        genLine: genLine + 1,
        genCol,
        source: map.sources[srcIdx] ?? '<unknown>',
        srcLine: srcLine + 1,
        srcCol,
      });
    }
  }
  return out;
}
