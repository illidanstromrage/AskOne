import zlib from 'zlib';
import { buildAttachmentMarkdown } from './attachmentMarkdown';

const b64 = (value: Buffer | string) =>
  Buffer.isBuffer(value)
    ? value.toString('base64')
    : Buffer.from(value, 'utf8').toString('base64');

const buildZip = (files: Record<string, string | Buffer>) => {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([name, value]) => {
    const nameBuffer = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
    const compressed = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    localParts.push(local, nameBuffer, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + compressed.length;
  });
  const centralOffset = offset;
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([...localParts, central, end]);
};

describe('attachment markdown parser', () => {
  test('converts text-like files to markdown', () => {
    const result = buildAttachmentMarkdown({
      filename: 'case.md',
      mimeType: 'text/markdown',
      contentBase64: b64('手机号 13915415877 的委托记录核查'),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('text');
    expect(result.markdown).toContain('case.md');
    expect(result.markdown).toContain('13915415877');
  });

  test('defers PDF parsing away from the web process', () => {
    const stream = zlib.deflateSync(
      Buffer.from('BT /F1 12 Tf (Hello PDF attachment) Tj ET', 'latin1'),
    );
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ', 'latin1'),
      Buffer.from(String(stream.length), 'latin1'),
      Buffer.from(' /Filter /FlateDecode >>\nstream\n', 'latin1'),
      stream,
      Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
    ]);

    const result = buildAttachmentMarkdown({
      filename: 'case.pdf',
      mimeType: 'application/pdf',
      contentBase64: b64(pdf),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('pdf-deferred');
    expect(result.markdown).toContain('PDF 文件：case.pdf');
    expect(result.markdown).not.toContain('Hello PDF attachment');
    expect(result.warnings.join('\n')).toContain('避免在 Web 进程中同步解析');
  });

  test('keeps large PDFs as file references instead of scanning streams', () => {
    const largePdf = Buffer.concat([
      Buffer.from('%PDF-1.7\n', 'latin1'),
      Buffer.alloc(2 * 1024 * 1024, 0x20),
      Buffer.from('\n%%EOF', 'latin1'),
    ]);

    const result = buildAttachmentMarkdown({
      filename: 'large.pdf',
      mimeType: 'application/pdf',
      contentBase64: b64(largePdf),
    });

    expect(result.parser).toBe('pdf-deferred');
    expect(result.extracted).toBe(true);
    expect(result.warnings.join('\n')).toContain('避免在 Web 进程中同步解析');
    expect(result.markdown).toContain('PDF 文件：large.pdf');
  });

  test('extracts DOCX text through lightweight zip xml parsing', () => {
    const docx = buildZip({
      'word/document.xml':
        '<w:document><w:body><w:p><w:r><w:t>祝福语</w:t></w:r></w:p><w:p><w:r><w:t>愿你顺利。</w:t></w:r></w:p></w:body></w:document>',
    });

    const result = buildAttachmentMarkdown({
      filename: 'letter.docx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentBase64: b64(docx),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('docx-lite');
    expect(result.markdown).toContain('祝福语');
    expect(result.markdown).toContain('愿你顺利');
  });

  test('extracts XLSX rows through lightweight zip xml parsing', () => {
    const xlsx = buildZip({
      'xl/sharedStrings.xml':
        '<sst><si><t>股票</t></si><si><t>价格</t></si><si><t>688302</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="s"><v>2</v></c><c><v>12.5</v></c></row></sheetData></worksheet>',
    });

    const result = buildAttachmentMarkdown({
      filename: 'stocks.xlsx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      contentBase64: b64(xlsx),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('xlsx-lite');
    expect(result.markdown).toContain('股票 | 价格');
    expect(result.markdown).toContain('688302 | 12.5');
  });

  test('extracts XLSM rows with the same lightweight spreadsheet parser', () => {
    const xlsm = buildZip({
      'xl/sharedStrings.xml':
        '<sst><si><t>指标</t></si><si><t>金额</t></si><si><t>收入</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c t="s"><v>2</v></c><c><v>8800</v></c></row></sheetData></worksheet>',
    });

    const result = buildAttachmentMarkdown({
      filename: 'macro-report.xlsm',
      mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
      contentBase64: b64(xlsm),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('xlsx-lite');
    expect(result.markdown).toContain('指标 | 金额');
    expect(result.markdown).toContain('收入 | 8800');
  });

  test('extracts PPTX slide text through lightweight zip xml parsing', () => {
    const pptx = buildZip({
      'ppt/slides/slide1.xml':
        '<p:sld><p:cSld><p:spTree><a:t>经营分析</a:t><a:t>收入增长 12%</a:t></p:spTree></p:cSld></p:sld>',
      'ppt/notesSlides/notesSlide1.xml':
        '<p:notes><a:t>讲稿备注：关注华东区。</a:t></p:notes>',
    });

    const result = buildAttachmentMarkdown({
      filename: 'review.pptx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      contentBase64: b64(pptx),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('pptx-lite');
    expect(result.markdown).toContain('经营分析');
    expect(result.markdown).toContain('收入增长 12%');
    expect(result.markdown).toContain('讲稿备注');
  });

  test('keeps legacy Office files as runtime-deferred attachment references', () => {
    const legacyOfficeMagic = Buffer.from([
      0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
    ]);

    const xls = buildAttachmentMarkdown({
      filename: 'legacy-sales.xls',
      mimeType: 'application/vnd.ms-excel',
      contentBase64: b64(legacyOfficeMagic),
    });
    const doc = buildAttachmentMarkdown({
      filename: 'legacy-report.doc',
      mimeType: 'application/msword',
      contentBase64: b64(legacyOfficeMagic),
    });
    const ppt = buildAttachmentMarkdown({
      filename: 'legacy-deck.ppt',
      mimeType: 'application/vnd.ms-powerpoint',
      contentBase64: b64(legacyOfficeMagic),
    });

    expect(xls.extracted).toBe(true);
    expect(xls.parser).toBe('legacy-office-deferred');
    expect(xls.markdown).toContain('旧版 Office 文件：legacy-sales.xls');
    expect(xls.markdown).toContain('Goose 容器中通过 localPath');
    expect(xls.warnings.join('\n')).toContain('旧版 Office');

    expect(doc.parser).toBe('legacy-office-deferred');
    expect(doc.markdown).toContain('legacy-report.doc');

    expect(ppt.parser).toBe('legacy-office-deferred');
    expect(ppt.markdown).toContain('legacy-deck.ppt');
  });

  test('treats TSV as a text-like attachment', () => {
    const result = buildAttachmentMarkdown({
      filename: 'sample.tsv',
      mimeType: 'text/tab-separated-values',
      contentBase64: b64('name\tamount\n华东\t100'),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('text');
    expect(result.markdown).toContain('华东\t100');
  });

  test('summarizes image metadata without OCR', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0x00, 0x00, 0x00, 0x0d]),
      Buffer.from('IHDR', 'ascii'),
      Buffer.from([0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x08]),
      Buffer.alloc(16),
    ]);

    const result = buildAttachmentMarkdown({
      filename: 'screen.png',
      mimeType: 'image/png',
      contentBase64: b64(png),
    });

    expect(result.extracted).toBe(true);
    expect(result.parser).toBe('image-metadata');
    expect(result.markdown).toContain('尺寸：16 x 8');
    expect(result.warnings).toContain(
      '图片轻量解析仅提取文件元数据，不做 OCR。',
    );
  });

  test('marks unsupported binary files without leaking encoded content', () => {
    const result = buildAttachmentMarkdown({
      filename: 'file.bin',
      mimeType: 'application/octet-stream',
      contentBase64: b64('binary'),
    });

    expect(result.extracted).toBe(false);
    expect(result.markdown).toContain('暂未提取到可读正文');
    expect(result.markdown).not.toContain('YmluYXJ5');
  });
});
