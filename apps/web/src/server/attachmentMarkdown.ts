import zlib from 'zlib';

export type AttachmentMarkdownResult = {
  markdown: string;
  parser: string;
  extracted: boolean;
  warnings: string[];
  charCount: number;
  truncated: boolean;
};

type AttachmentMarkdownInput = {
  filename?: string;
  mimeType?: string;
  contentBase64: string;
  maxChars?: number;
};

const DEFAULT_MAX_CHARS = 24000;
const ZIP_ENTRY_LIMIT = Number(
  process.env.ASK_PLUS_ATTACHMENT_ZIP_ENTRY_LIMIT || 80,
);
const ZIP_ENTRY_COMPRESSED_LIMIT = Number(
  process.env.ASK_PLUS_ATTACHMENT_ZIP_ENTRY_COMPRESSED_BYTES ||
    1.5 * 1024 * 1024,
);
const ZIP_TOTAL_UNCOMPRESSED_LIMIT = Number(
  process.env.ASK_PLUS_ATTACHMENT_ZIP_TOTAL_UNCOMPRESSED_BYTES ||
    4 * 1024 * 1024,
);
const XML_TEXT_LIMIT = Number(
  process.env.ASK_PLUS_ATTACHMENT_XML_TEXT_BYTES || 1 * 1024 * 1024,
);

const isTextLike = (filename = '', mimeType = '') => {
  const lowerName = filename.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  return (
    lowerMime.startsWith('text/') ||
    [
      'application/json',
      'application/xml',
      'application/x-ndjson',
      'text/csv',
      'text/tab-separated-values',
    ].includes(lowerMime) ||
    /\.(txt|md|markdown|csv|tsv|json|xml|yaml|yml|sql|log)$/i.test(lowerName)
  );
};

const truncate = (value: string, maxChars: number) => {
  const normalized = value.replace(/\u0000/g, '').trim();
  if (normalized.length <= maxChars) {
    return { value: normalized, truncated: false };
  }
  return {
    value: `${normalized.slice(0, maxChars).trimEnd()}\n\n[内容过长，已截断]`,
    truncated: true,
  };
};

const buildPdfDeferredMarkdown = ({
  filename,
  mimeType,
  size,
}: {
  filename: string;
  mimeType: string;
  size: number;
}) =>
  [
    `PDF 文件：${filename}`,
    `类型：${mimeType || 'application/pdf'}`,
    `大小：${size} bytes`,
    'PDF 正文未在 Web 主线程同步解析；请在 Goose 容器中通过 localPath 使用可用文档工具处理原文件。Docling/OCR 视觉解析链路当前停用，仅保留预留入口。',
  ].join('\n');

const buildLegacyOfficeDeferredMarkdown = ({
  filename,
  mimeType,
  size,
}: {
  filename: string;
  mimeType: string;
  size: number;
}) =>
  [
    `旧版 Office 文件：${filename}`,
    `类型：${mimeType || 'application/octet-stream'}`,
    `大小：${size} bytes`,
    '旧版 .xls/.doc/.ppt 是二进制 Office 格式，Web 进程只保留原文件引用；请在 Goose 容器中通过 localPath 使用 Python/Office 工具读取原文件。',
    filename.toLowerCase().endsWith('.xls')
      ? 'Excel 97-2003 .xls 可在 runtime 中使用 pandas + xlrd 读取。'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

type ZipEntry = {
  name: string;
  buffer: Buffer;
};

const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_SIGNATURE = 0x04034b50;

const findZipEndOfCentralDirectory = (buffer: Buffer) => {
  const start = Math.max(0, buffer.length - 66000);
  for (let index = buffer.length - 22; index >= start; index -= 1) {
    if (buffer.readUInt32LE(index) === ZIP_EOCD_SIGNATURE) return index;
  }
  return -1;
};

const readZipEntries = (buffer: Buffer): ZipEntry[] => {
  const eocdOffset = findZipEndOfCentralDirectory(buffer);
  if (eocdOffset < 0 || eocdOffset + 22 > buffer.length) return [];
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntry[] = [];
  let totalUncompressed = 0;

  for (
    let entryIndex = 0;
    entryIndex < totalEntries &&
    entryIndex < ZIP_ENTRY_LIMIT &&
    centralOffset + 46 <= buffer.length;
    entryIndex += 1
  ) {
    if (buffer.readUInt32LE(centralOffset) !== ZIP_CENTRAL_SIGNATURE) break;
    const method = buffer.readUInt16LE(centralOffset + 10);
    const compressedSize = buffer.readUInt32LE(centralOffset + 20);
    const uncompressedSize = buffer.readUInt32LE(centralOffset + 24);
    const filenameLength = buffer.readUInt16LE(centralOffset + 28);
    const extraLength = buffer.readUInt16LE(centralOffset + 30);
    const commentLength = buffer.readUInt16LE(centralOffset + 32);
    const localHeaderOffset = buffer.readUInt32LE(centralOffset + 42);
    const nameStart = centralOffset + 46;
    const name = buffer
      .subarray(nameStart, nameStart + filenameLength)
      .toString('utf8');
    centralOffset = nameStart + filenameLength + extraLength + commentLength;

    try {
      if (
        !name ||
        localHeaderOffset + 30 > buffer.length ||
        buffer.readUInt32LE(localHeaderOffset) !== ZIP_LOCAL_SIGNATURE
      ) {
        continue;
      }
      const localFilenameLength = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart =
        localHeaderOffset + 30 + localFilenameLength + localExtraLength;
      if (
        dataStart + compressedSize > buffer.length ||
        compressedSize > ZIP_ENTRY_COMPRESSED_LIMIT ||
        totalUncompressed + uncompressedSize > ZIP_TOTAL_UNCOMPRESSED_LIMIT
      ) {
        continue;
      }
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      const entryBuffer =
        method === 0
          ? Buffer.from(compressed)
          : method === 8
            ? zlib.inflateRawSync(compressed)
            : Buffer.alloc(0);
      if (entryBuffer.length) {
        totalUncompressed += entryBuffer.length;
        entries.push({ name, buffer: entryBuffer });
      }
    } catch {
      // Skip malformed entries and keep parsing the rest of the archive.
    }
  }

  return entries;
};

const decodeXmlEntities = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16)),
    );

const extractTaggedText = (xml: string, tagName: string) =>
  Array.from(
    xml.matchAll(
      new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'g'),
    ),
  )
    .map((match) => decodeXmlEntities(match[1].replace(/<[^>]+>/g, '')))
    .join('');

const extractDocxMarkdown = (buffer: Buffer) => {
  const entries = readZipEntries(buffer);
  const xmlEntries = entries.filter((entry) =>
    /^word\/(?:document|header\d*|footer\d*)\.xml$/i.test(entry.name),
  );
  const paragraphs = xmlEntries.flatMap((entry) =>
    entry.buffer
      .subarray(0, XML_TEXT_LIMIT)
      .toString('utf8')
      .split(/<\/w:p>/i)
      .map((paragraph) => extractTaggedText(paragraph, 'w:t').trim())
      .filter(Boolean),
  );
  return paragraphs.join('\n');
};

const findEntryText = (entries: ZipEntry[], name: string) =>
  entries
    .find((entry) => entry.name.toLowerCase() === name.toLowerCase())
    ?.buffer.subarray(0, XML_TEXT_LIMIT)
    .toString('utf8') || '';

const extractXlsxSharedStrings = (entries: ZipEntry[]) => {
  const xml = findEntryText(entries, 'xl/sharedStrings.xml');
  if (!xml) return [];
  return Array.from(xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)).map((match) =>
    extractTaggedText(match[1], 't').trim(),
  );
};

const getCellValue = (cellXml: string, sharedStrings: string[]) => {
  const cellMatch = cellXml.match(/<c\b([^>]*)>([\s\S]*?)<\/c>/);
  if (!cellMatch) return '';
  const attrs = cellMatch[1] || '';
  const body = cellMatch[2] || '';
  if (/\bt=["']s["']/.test(attrs)) {
    const index = Number(body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] || -1);
    return sharedStrings[index] || '';
  }
  if (/\bt=["']inlineStr["']/.test(attrs)) {
    return extractTaggedText(body, 't').trim();
  }
  return decodeXmlEntities(
    (body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] || '').trim(),
  );
};

const extractXlsxMarkdown = (buffer: Buffer) => {
  const entries = readZipEntries(buffer);
  const sharedStrings = extractXlsxSharedStrings(entries);
  const sheets = entries
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name));

  return sheets
    .map((sheet, sheetIndex) => {
      const rows = Array.from(
        sheet.buffer
          .subarray(0, XML_TEXT_LIMIT)
          .toString('utf8')
          .matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g),
      )
        .slice(0, 80)
        .map((row) =>
          Array.from(row[1].matchAll(/<c\b[^>]*>[\s\S]*?<\/c>/g))
            .map((cell) => getCellValue(cell[0], sharedStrings))
            .filter((value) => value !== '')
            .join(' | '),
        )
        .filter(Boolean);
      if (!rows.length) return '';
      return [`## Sheet ${sheetIndex + 1}`, ...rows].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
};

const extractPptxMarkdown = (buffer: Buffer) => {
  const entries = readZipEntries(buffer);
  const slideEntries = entries
    .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/i.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name));
  const notesEntries = entries
    .filter((entry) =>
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(entry.name),
    )
    .sort((left, right) => left.name.localeCompare(right.name));

  const slideText = slideEntries
    .slice(0, 60)
    .map((entry, index) => {
      const text = Array.from(
        entry.buffer
          .subarray(0, XML_TEXT_LIMIT)
          .toString('utf8')
          .matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g),
      )
        .map((match) => decodeXmlEntities(match[1]).trim())
        .filter(Boolean)
        .join('\n');
      return text ? [`## Slide ${index + 1}`, text].join('\n') : '';
    })
    .filter(Boolean);

  const notesText = notesEntries
    .slice(0, 20)
    .map((entry, index) => {
      const text = Array.from(
        entry.buffer
          .subarray(0, XML_TEXT_LIMIT)
          .toString('utf8')
          .matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g),
      )
        .map((match) => decodeXmlEntities(match[1]).trim())
        .filter(Boolean)
        .join('\n');
      return text ? [`## Notes ${index + 1}`, text].join('\n') : '';
    })
    .filter(Boolean);

  return [...slideText, ...notesText].join('\n\n');
};

const readUInt24LE = (buffer: Buffer, offset: number) =>
  buffer[offset] + (buffer[offset + 1] << 8) + (buffer[offset + 2] << 16);

const getImageDimensions = (buffer: Buffer) => {
  if (
    buffer.length >= 24 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return {
      format: 'PNG',
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  if (
    buffer.length >= 10 &&
    buffer.subarray(0, 3).toString('ascii') === 'GIF'
  ) {
    return {
      format: 'GIF',
      width: buffer.readUInt16LE(6),
      height: buffer.readUInt16LE(8),
    };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    if (
      buffer.subarray(12, 16).toString('ascii') === 'VP8X' &&
      buffer.length >= 30
    ) {
      return {
        format: 'WEBP',
        width: readUInt24LE(buffer, 24) + 1,
        height: readUInt24LE(buffer, 27) + 1,
      };
    }
    return { format: 'WEBP' };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      const size = buffer.readUInt16BE(offset + 2);
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      ) {
        return {
          format: 'JPEG',
          width: buffer.readUInt16BE(offset + 7),
          height: buffer.readUInt16BE(offset + 5),
        };
      }
      offset += Math.max(size + 2, 2);
    }
    return { format: 'JPEG' };
  }
  return null;
};

const extractImageMarkdown = ({
  filename,
  mimeType,
  buffer,
}: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}) => {
  const dimensions = getImageDimensions(buffer);
  return [
    `图片文件：${filename}`,
    `类型：${mimeType || 'unknown'}`,
    dimensions?.format ? `格式：${dimensions.format}` : '',
    dimensions?.width && dimensions?.height
      ? `尺寸：${dimensions.width} x ${dimensions.height}`
      : '',
    `大小：${buffer.length} bytes`,
    '轻量解析暂不做 OCR；如果图片包含关键文字，请补充 OCR 服务或让用户提供文字内容。',
  ]
    .filter(Boolean)
    .join('\n');
};

export const buildAttachmentMarkdown = ({
  filename = '附件',
  mimeType = 'application/octet-stream',
  contentBase64,
  maxChars = DEFAULT_MAX_CHARS,
}: AttachmentMarkdownInput): AttachmentMarkdownResult => {
  const buffer = Buffer.from(contentBase64 || '', 'base64');
  const warnings: string[] = [];
  let parser = 'unsupported';
  let body = '';
  const lowerName = filename.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  if (isTextLike(filename, mimeType)) {
    parser = 'text';
    body = buffer.toString('utf8');
  } else if (lowerMime.includes('pdf') || lowerName.endsWith('.pdf')) {
    parser = 'pdf-deferred';
    body = buildPdfDeferredMarkdown({
      filename,
      mimeType,
      size: buffer.length,
    });
    warnings.push('PDF 已保留为原始文件引用，避免在 Web 进程中同步解析。');
  } else if (
    lowerMime.includes('wordprocessingml') ||
    lowerName.endsWith('.docx')
  ) {
    parser = 'docx-lite';
    body = extractDocxMarkdown(buffer);
    if (!body) warnings.push('当前 DOCX 轻量解析器未能提取可读正文。');
  } else if (
    lowerMime.includes('spreadsheetml') ||
    lowerMime.includes('sheet.macroenabled') ||
    /\.(xlsx|xlsm)$/i.test(lowerName)
  ) {
    parser = 'xlsx-lite';
    body = extractXlsxMarkdown(buffer);
    if (!body) warnings.push('当前 XLSX 轻量解析器未能提取可读表格。');
  } else if (
    lowerMime.includes('presentationml') ||
    /\.(pptx)$/i.test(lowerName)
  ) {
    parser = 'pptx-lite';
    body = extractPptxMarkdown(buffer);
    if (!body) warnings.push('当前 PPTX 轻量解析器未能提取可读文本。');
  } else if (
    lowerMime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp)$/i.test(lowerName)
  ) {
    parser = 'image-metadata';
    body = extractImageMarkdown({ filename, mimeType, buffer });
    warnings.push('图片轻量解析仅提取文件元数据，不做 OCR。');
  } else if (
    [
      'application/vnd.ms-excel',
      'application/msword',
      'application/vnd.ms-powerpoint',
    ].includes(lowerMime) ||
    /\.(doc|xls|ppt)$/i.test(lowerName)
  ) {
    parser = 'legacy-office-deferred';
    body = buildLegacyOfficeDeferredMarkdown({
      filename,
      mimeType,
      size: buffer.length,
    });
    warnings.push('旧版 Office 二进制格式已保留为原始文件引用。');
  } else {
    warnings.push('当前附件类型暂未接入 Markdown 解析器。');
  }

  const { value, truncated } = truncate(body, maxChars);
  const markdown = value
    ? [`# ${filename}`, '', value].join('\n')
    : [
        `# ${filename}`,
        '',
        `> 暂未提取到可读正文。类型：${mimeType || 'unknown'}。`,
      ].join('\n');

  return {
    markdown,
    parser,
    extracted: Boolean(value),
    warnings,
    charCount: value.length,
    truncated,
  };
};
