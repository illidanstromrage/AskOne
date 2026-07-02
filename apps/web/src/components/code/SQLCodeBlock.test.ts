import fs from 'node:fs';
import path from 'node:path';

describe('SQLCodeBlock bundle boundary', () => {
  const codeDir = path.join(process.cwd(), 'src', 'components', 'code');

  test('keeps read-only SQL rendering independent from the Ace editor bundle', () => {
    const sqlCodeBlockSource = fs.readFileSync(
      path.join(codeDir, 'SQLCodeBlock.tsx'),
      'utf8',
    );
    const baseCodeBlockSource = fs.readFileSync(
      path.join(codeDir, 'BaseCodeBlock.tsx'),
      'utf8',
    );

    expect(sqlCodeBlockSource).not.toContain('window as any');
    expect(baseCodeBlockSource).not.toContain('@/components/editor/AceEditor');
  });
});
