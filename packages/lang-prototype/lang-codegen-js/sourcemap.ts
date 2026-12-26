const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeVlq(value: number): string {
  let vlq = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = '';
  do {
    let digit = vlq & 0x1f;
    vlq >>>= 5;
    if (vlq > 0) digit |= 0x20;
    out += BASE64_CHARS[digit];
  } while (vlq > 0);
  return out;
}

export interface SourceMapV3 {
  version: 3;
  file: string;
  sources: string[];
  sourcesContent: string[];
  names: string[];
  mappings: string;
}

interface Segment {
  genCol: number;
  srcIdx: number;
  srcLine: number; // 0-based
  srcCol: number;  // 0-based
}

export class SourceMapBuilder {
  private readonly lines: Segment[][] = [];

  constructor(
    private readonly generatedFile: string,
    private readonly sourceFile: string,
    private readonly sourceContent: string,
  ) {}

  addMapping(genLineZeroBased: number, genCol: number, srcLineOneBased: number, srcColOneBased: number): void {
    while (this.lines.length <= genLineZeroBased) {
      this.lines.push([]);
    }
    this.lines[genLineZeroBased]!.push({
      genCol: Math.max(0, genCol),
      srcIdx: 0,
      srcLine: Math.max(0, srcLineOneBased - 1),
      srcCol: Math.max(0, srcColOneBased - 1),
    });
  }

  build(): SourceMapV3 {
    let prevSrcIdx = 0;
    let prevSrcLine = 0;
    let prevSrcCol = 0;

    const encodedLines = this.lines.map((segs) => {
      let prevGenCol = 0;
      const parts: string[] = [];
      for (const s of segs) {
        let segStr = encodeVlq(s.genCol - prevGenCol);
        segStr += encodeVlq(s.srcIdx - prevSrcIdx);
        segStr += encodeVlq(s.srcLine - prevSrcLine);
        segStr += encodeVlq(s.srcCol - prevSrcCol);
        prevGenCol = s.genCol;
        prevSrcIdx = s.srcIdx;
        prevSrcLine = s.srcLine;
        prevSrcCol = s.srcCol;
        parts.push(segStr);
      }
      return parts.join(',');
    });

    return {
      version: 3,
      file: this.generatedFile,
      sources: [this.sourceFile],
      sourcesContent: [this.sourceContent],
      names: [],
      mappings: encodedLines.join(';'),
    };
  }
}
