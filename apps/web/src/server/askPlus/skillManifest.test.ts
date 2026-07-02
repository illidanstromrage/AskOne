import fs from 'node:fs';
import path from 'node:path';

const askOneSkillNames = [
  'askone-intent-router',
  'askone-metadata-grounding',
  'askone-data-analyst',
  'askone-sql-author',
  'askone-data-sampler',
  'askone-artifact-producer',
];

const skillRoot = path.resolve(process.cwd(), '../goose-runtime/skills');

const readFrontmatter = (content: string) => {
  const match = content.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) return {};
  return Object.fromEntries(
    match[1]
      .split('\n')
      .map((line) => line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/))
      .filter((item): item is RegExpMatchArray => Boolean(item))
      .map((item) => [item[1], item[2].replace(/^['"]|['"]$/g, '')]),
  );
};

describe('AskOne Goose skill manifests', () => {
  test.each(askOneSkillNames)(
    '%s has discoverable Goose frontmatter',
    (name) => {
      const skillFile = path.join(skillRoot, name, 'SKILL.md');
      const content = fs.readFileSync(skillFile, 'utf8');
      const frontmatter = readFrontmatter(content);

      expect(frontmatter.name).toBe(name);
      expect(frontmatter.description).toBeTruthy();
    },
  );
});
