import { deflateRawSync, inflateRawSync } from 'node:zlib';

export interface XlsxColumnDef {
  key: string;
  header: string;
  width?: number;
}

export interface XlsxSheetInput {
  name: string;
  columns: XlsxColumnDef[];
  rows: Array<Record<string, unknown>>;
}

// ============================================================================
// Standard CRC-32 for ZIP archive generation
// ============================================================================
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ============================================================================
// Minimal In-Memory ZIP Writer (Deflate method 8)
// ============================================================================
function createZipArchive(
  entries: Array<{ name: string; data: Buffer }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed);
    const crc = crc32(uncompressed);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // compression method: deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

// ============================================================================
// Hardened In-Memory ZIP Reader (Zero filesystem access, Zip-Bomb Protected)
// ============================================================================
const MAX_ZIP_ENTRIES = 64;
const MAX_SINGLE_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;

function readZipArchive(buf: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (EOCD) scanning backwards
  const minPos = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let pos = buf.length - 22; pos >= minPos; pos -= 1) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid XLSX archive: ZIP directory not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error('XLSX archive contains too many entries.');
  }
  if (cdOffset + cdSize > buf.length) {
    throw new Error('Corrupted XLSX central directory.');
  }

  const files = new Map<string, Buffer>();
  let cursor = cdOffset;
  let totalDecompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid XLSX central directory entry.');
    }
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const entryName = buf
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString('utf8')
      .replace(/^\/+/, '');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject path traversal sequences
    if (entryName.includes('..') || entryName.includes('\\')) {
      continue;
    }
    if (entryName.endsWith('/')) continue;

    if (uncompressedSize > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error('XLSX entry exceeds safe decompression limit.');
    }

    if (
      localHeaderOffset + 30 > buf.length ||
      buf.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error('Invalid XLSX local file header.');
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error('Truncated XLSX entry data.');
    }

    const rawSlice = buf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(rawSlice);
    } else if (method === 8) {
      data = inflateRawSync(rawSlice, {
        maxOutputLength: MAX_SINGLE_ENTRY_BYTES,
      });
    } else {
      throw new Error(`Unsupported XLSX compression method (${method}).`);
    }

    totalDecompressed += data.length;
    if (totalDecompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('XLSX archive exceeds total safe memory limit.');
    }

    files.set(entryName, data);
  }

  return files;
}

// ============================================================================
// XML Utilities & Column Index Conversion
// ============================================================================
function escapeXml(value: string): string {
  return value
    // Strip illegal XML 1.0 control characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function colIndexToLetter(index1Based: number): string {
  let n = index1Based;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function colLetterToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase();
  let result = 0;
  for (let i = 0; i < letters.length; i += 1) {
    result = result * 26 + (letters.charCodeAt(i) - 64);
  }
  return result;
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || 'Sheet';
}

// ============================================================================
// Public XLSX Workbook Builder
// ============================================================================
export function buildXlsxWorkbook(sheets: XlsxSheetInput[]): Buffer {
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetName(s.name || `Sheet${idx + 1}`),
  }));

  const sheetOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = safeSheets
    .map(
      (s, idx) =>
        `<sheet name="${escapeXml(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
    )
    .join('')}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  // Minimal clean styles.xml: style 0 = default, style 1 = bold header
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const zipEntries: Array<{ name: string; data: Buffer }> = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRelsXml, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
  ];

  safeSheets.forEach((sheet, idx) => {
    const colsXml = `<cols>${sheet.columns
      .map(
        (c, cIdx) =>
          `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${c.width || 18}" customWidth="1"/>`,
      )
      .join('')}</cols>`;

    const rowParts: string[] = [];

    // Header row (row 1)
    const headerCells = sheet.columns
      .map((col, cIdx) => {
        const ref = `${colIndexToLetter(cIdx + 1)}1`;
        return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`;
      })
      .join('');
    rowParts.push(`<row r="1">${headerCells}</row>`);

    // Data rows
    sheet.rows.forEach((rowObj, rIdx) => {
      const rowNum = rIdx + 2;
      const cells = sheet.columns
        .map((col, cIdx) => {
          const ref = `${colIndexToLetter(cIdx + 1)}${rowNum}`;
          const raw = rowObj[col.key];
          if (raw === null || raw === undefined || raw === '') {
            return '';
          }
          if (typeof raw === 'number' && Number.isFinite(raw)) {
            return `<c r="${ref}"><v>${raw}</v></c>`;
          }
          const strVal = String(raw);
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(strVal)}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      rowParts.push(`<row r="${rowNum}">${cells}</row>`);
    });

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowParts.join('')}</sheetData>
</worksheet>`;

    zipEntries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: Buffer.from(sheetXml, 'utf8'),
    });
  });

  return createZipArchive(zipEntries);
}

// ============================================================================
// Public XLSX Workbook Parser (Supports Shared Strings, Inline Strings, Numbers)
// ============================================================================
function parseSharedStrings(xml: string): string[] {
  const result: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let combined = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += unescapeXml(tMatch[1]);
    }
    result.push(combined);
  }
  return result;
}

function parseWorksheetRows(
  xml: string,
  sharedStrings: string[],
): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowContent = rowMatch[1];
    const rowArr: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const refMatch = /\br="([A-Za-z]+\d+)"/.exec(attrs);
      const colIdx = refMatch ? colLetterToIndex(refMatch[1]) - 1 : fallbackCol;
      fallbackCol = colIdx + 1;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(body)) !== null) {
          value += unescapeXml(tMatch[1]);
        }
      } else if (cellType === 's') {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const idx = vMatch ? Number.parseInt(vMatch[1].trim(), 10) : -1;
        value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (cellType === 'b') {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        value = vMatch && vMatch[1].trim() === '1' ? 'true' : 'false';
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        value = vMatch ? unescapeXml(vMatch[1]) : '';
      }

      rowArr[colIdx] = value;
    }

    if (rowArr.some((v) => v !== undefined && v !== '')) {
      rows.push(rowArr);
    }
  }

  return rows;
}

export function parseXlsxWorkbook(
  buffer: Buffer,
): Array<{ name: string; rows: string[][] }> {
  const files = readZipArchive(buffer);

  const sharedStringsBuf = files.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsBuf
    ? parseSharedStrings(sharedStringsBuf.toString('utf8'))
    : [];

  // Map relationship IDs to target paths
  const relMap = new Map<string, string>();
  const relsBuf = files.get('xl/_rels/workbook.xml.rels');
  if (relsBuf) {
    const relsXml = relsBuf.toString('utf8');
    const relRegex = /<Relationship\b([^>]+)\/?>/g;
    let match: RegExpExecArray | null;
    while ((match = relRegex.exec(relsXml)) !== null) {
      const attrs = match[1];
      const idM = /\bId="([^"]+)"/.exec(attrs);
      const targetM = /\bTarget="([^"]+)"/.exec(attrs);
      if (idM && targetM) {
        const target = targetM[1].replace(/^\/+/, '');
        relMap.set(idM[1], target.startsWith('xl/') ? target : `xl/${target}`);
      }
    }
  }

  const sheets: Array<{ name: string; rows: string[][] }> = [];
  const wbBuf = files.get('xl/workbook.xml');
  if (wbBuf) {
    const wbXml = wbBuf.toString('utf8');
    const sheetRegex = /<sheet\b([^>]+)\/?>/g;
    let match: RegExpExecArray | null;
    while ((match = sheetRegex.exec(wbXml)) !== null) {
      const attrs = match[1];
      const nameM = /\bname="([^"]+)"/.exec(attrs);
      const rIdM = /\br:id="([^"]+)"/.exec(attrs);
      if (nameM && rIdM) {
        const targetPath = relMap.get(rIdM[1]);
        const sheetBuf = targetPath ? files.get(targetPath) : undefined;
        if (sheetBuf) {
          sheets.push({
            name: unescapeXml(nameM[1]),
            rows: parseWorksheetRows(sheetBuf.toString('utf8'), sharedStrings),
          });
        }
      }
    }
  }

  // Fallback if workbook.xml didn't map sheets
  if (sheets.length === 0) {
    for (const [path, sheetBuf] of files.entries()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(path)) {
        sheets.push({
          name: path.split('/').pop() || 'Sheet',
          rows: parseWorksheetRows(sheetBuf.toString('utf8'), sharedStrings),
        });
      }
    }
  }

  return sheets;
}
