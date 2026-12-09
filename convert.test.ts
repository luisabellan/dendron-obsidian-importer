import { describe, expect, it } from 'vitest';
import {
    convertTags,
    isAssetPath,
    parseDendronName,
    parseMappingRules,
    relativeParts,
    rewriteAssetLinks,
    rewriteWikilinks,
    targetPath,
} from './convert';

describe('parseDendronName', () => {
    it('splits dot notation into segments', () => {
        expect(parseDendronName('snippets.sql-server.foo.md')).toEqual(['snippets', 'sql-server', 'foo']);
    });

    it('ignores non-notes', () => {
        expect(parseDendronName('root.md')).toBeNull();
        expect(parseDendronName('root.schema.yml')).toBeNull();
        expect(parseDendronName('image.png')).toBeNull();
        expect(parseDendronName('.md')).toBeNull();
    });

    it('accepts a top-level note', () => {
        expect(parseDendronName('foo.md')).toEqual(['foo']);
    });
});

describe('targetPath', () => {
    it("maps the issue's example into folders, leaf name", () => {
        expect(targetPath('snippets.sql-server.foo.md', false)).toEqual({
            folder: 'snippets/sql-server',
            fileName: 'foo.md',
        });
        expect(targetPath('snippets.sql-server.bar.md', false)).toEqual({
            folder: 'snippets/sql-server',
            fileName: 'bar.md',
        });
    });

    it("maps the issue's example keeping the full file name", () => {
        expect(targetPath('snippets.sql-server.foo.md', true)).toEqual({
            folder: 'snippets/sql-server',
            fileName: 'snippets.sql-server.foo.md',
        });
    });

    it('puts top-level notes at the import root', () => {
        expect(targetPath('foo.md', false)).toEqual({ folder: '', fileName: 'foo.md' });
        expect(targetPath('foo.md', true)).toEqual({ folder: '', fileName: 'foo.md' });
    });

    it('handles daily notes', () => {
        expect(targetPath('daily.journal.2024.03.15.md', false)).toEqual({
            folder: 'daily/journal/2024/03',
            fileName: '15.md',
        });
    });

    it('lowercases a capitalised Daily top-level folder', () => {
        expect(targetPath('Daily.journal.2024.03.15.md', false)).toEqual({
            folder: 'daily/journal/2024/03',
            fileName: '15.md',
        });
    });

    it('replaces characters Obsidian rejects', () => {
        expect(targetPath('a:b.c?.md', false)).toEqual({ folder: 'a-b', fileName: 'c-.md' });
    });

    it('returns null for ignored files', () => {
        expect(targetPath('root.md', false)).toBeNull();
        expect(targetPath('root.schema.yml', true)).toBeNull();
    });
});

describe('rewriteWikilinks', () => {
    it('rewrites plain links', () => {
        expect(rewriteWikilinks('see [[a.b.c]]')).toBe('see [[a/b/c]]');
    });

    it('moves the alias after the target (Dendron is alias-first, Obsidian is target-first)', () => {
        expect(rewriteWikilinks('[[My note|a.b.c]]')).toBe('[[a/b/c|My note]]');
    });

    it('keeps anchors, and the anchor stays with the target', () => {
        expect(rewriteWikilinks('[[a.b.c#intro]]')).toBe('[[a/b/c#intro]]');
        expect(rewriteWikilinks('[[alias|a.b.c#intro]]')).toBe('[[a/b/c#intro|alias]]');
    });

    it('with rewritePaths off only fixes the alias order and strips the vault prefix', () => {
        const keep = { rewritePaths: false };
        expect(rewriteWikilinks('[[My note|a.b.c]]', [], keep)).toBe('[[a.b.c|My note]]');
        expect(rewriteWikilinks('[[a.b.c]]', [], keep)).toBe('[[a.b.c]]');
        expect(rewriteWikilinks('[[v|dendron://vault/a.b#x]]', [], keep)).toBe('[[a.b#x|v]]');
    });

    it('uses a final path override for renamed notes', () => {
        const finalPaths = new Map([['work.task', 'Archive/work.task']]);
        expect(rewriteWikilinks('[[Read more|work.task]]', [], { finalPaths })).toBe('[[Archive/work.task|Read more]]');
    });

    it('handles embeds and cross-vault links', () => {
        expect(rewriteWikilinks('![[a.b.c]]')).toBe('![[a/b/c]]');
        expect(rewriteWikilinks('[[dendron://other/a.b]]')).toBe('[[a/b]]');
    });

    it('leaves dotless links and plain text alone', () => {
        expect(rewriteWikilinks('[[foo]] and [[foo#bar]] and a.b.c')).toBe('[[foo]] and [[foo#bar]] and a.b.c');
    });

    it('rewrites several links on one line', () => {
        expect(rewriteWikilinks('[[a.b]] then [[c.d.e]]')).toBe('[[a/b]] then [[c/d/e]]');
    });
});

describe('parseMappingRules', () => {
    it('parses rules, skips blanks and comments, reports bad lines', () => {
        const { rules, errors } = parseMappingRules(
            ['# comment', '', 'daily.journal => Journal/Daily', 'foo => ', 'no arrow', ' => X'].join('\n'),
        );
        expect(rules).toEqual([
            { from: ['daily', 'journal'], to: ['Journal', 'Daily'] },
            { from: ['foo'], to: [] },
        ]);
        expect(errors).toHaveLength(2);
        expect(errors[0]).toContain('Line 5');
        expect(errors[1]).toContain('Line 6');
    });
});

describe('custom mapping', () => {
    const { rules } = parseMappingRules('daily.journal => Journal\nprojects => Work/Projects');

    it('re-roots the matched prefix', () => {
        expect(targetPath('daily.journal.2023.01.15.md', true, rules)).toEqual({
            folder: 'Journal/2023/01',
            fileName: 'daily.journal.2023.01.15.md',
        });
        expect(targetPath('projects.alpha.notes.md', false, rules)).toEqual({
            folder: 'Work/Projects/alpha',
            fileName: 'notes.md',
        });
    });

    it('puts an exact match inside the target folder', () => {
        expect(targetPath('daily.journal.md', false, rules)).toEqual({ folder: 'Journal', fileName: 'journal.md' });
    });

    it('leaves unmatched notes alone', () => {
        expect(targetPath('other.thing.md', false, rules)).toEqual({ folder: 'other', fileName: 'thing.md' });
    });

    it('first matching rule wins', () => {
        const ordered = parseMappingRules('a => First\na.b => Second').rules;
        expect(targetPath('a.b.c.md', false, ordered)?.folder).toBe('First/b');
    });

    it('written path and rewritten link always agree (preserve off)', () => {
        const names = [
            'daily.journal.2023.01.15',
            'daily.journal',
            'projects.alpha.notes',
            'projects',
            'other.thing',
            'solo',
        ];
        for (const base of names) {
            const t = targetPath(`${base}.md`, false, rules);
            expect(t).not.toBeNull();
            const written = `${t?.folder ? t.folder + '/' : ''}${t?.fileName.replace(/\.md$/, '')}`;
            expect(rewriteWikilinks(`[[${base}]]`, rules)).toBe(`[[${written}]]`);
        }
    });
});

describe('convertTags', () => {
    it('converts inline hierarchy tags', () => {
        expect(convertTags('see #lang.ts and #a.b.c here')).toBe('see #lang/ts and #a/b/c here');
        expect(convertTags('#top.level at start')).toBe('#top/level at start');
    });

    it('leaves non-tags alone', () => {
        const src = [
            '# Heading.with.dots',
            'version #1.2 and #123',
            'link [x](#a.b) and [[note#a.b]] and http://x.com/#a.b',
            'code `#a.b` inline',
            '#plain',
        ].join('\n');
        expect(convertTags(src)).toBe(src);
    });

    it('skips fenced code', () => {
        const src = ['```', '#a.b', '```', '~~~', '#c.d', '~~~', '#e.f'].join('\n');
        expect(convertTags(src)).toBe(['```', '#a.b', '```', '~~~', '#c.d', '~~~', '#e.f'.replace('#e.f', '#e/f')].join('\n'));
    });

    it('converts frontmatter tags in scalar, inline-list and dash-list forms', () => {
        expect(convertTags('---\ntags: lang.ts\n---\nbody')).toBe('---\ntags: lang/ts\n---\nbody');
        expect(convertTags('---\ntags: [a.b, c]\n---')).toBe('---\ntags: [a/b, c]\n---');
        expect(convertTags('---\ntitle: x.y\ntags:\n  - a.b\n  - c\nother: 1.2\n---')).toBe(
            '---\ntitle: x.y\ntags:\n  - a/b\n  - c\nother: 1.2\n---',
        );
    });

    it('leaves unreadable frontmatter tags untouched', () => {
        const src = '---\ntags: {a.b: 1}\n---';
        expect(convertTags(src)).toBe(src);
    });

    it('does not treat a lone --- as frontmatter', () => {
        expect(convertTags('---\n#a.b')).toBe('---\n#a/b');
    });
});

describe('assets', () => {
    it('strips the picked folder name and detects assets', () => {
        expect(relativeParts('vault/assets/images/a.png')).toEqual(['assets', 'images', 'a.png']);
        expect(isAssetPath(['assets', 'images', 'a.png'])).toBe(true);
        expect(isAssetPath(['assets', '.hidden', 'a.png'])).toBe(false);
        expect(isAssetPath(['assets', 'x.schema.yml'])).toBe(false);
        expect(isAssetPath(['a.b.md'])).toBe(false);
        expect(isAssetPath(['other', 'a.png'])).toBe(false);
    });

    const assets = new Set(['assets/images/a b.png', 'assets/doc.pdf']);

    it('adds ../ per folder level for every link form', () => {
        expect(rewriteAssetLinks('![x](assets/doc.pdf)', 2, assets)).toBe('![x](../../assets/doc.pdf)');
        expect(rewriteAssetLinks('![x](./assets/doc.pdf)', 1, assets)).toBe('![x](../assets/doc.pdf)');
        expect(rewriteAssetLinks('![x](/assets/doc.pdf)', 1, assets)).toBe('![x](../assets/doc.pdf)');
        expect(rewriteAssetLinks('![x](<assets/images/a b.png>)', 1, assets)).toBe('![x](<../assets/images/a b.png>)');
        expect(rewriteAssetLinks('![x](assets/images/a%20b.png)', 1, assets)).toBe('![x](../assets/images/a%20b.png)');
        expect(rewriteAssetLinks('[d](assets/doc.pdf "Title")', 1, assets)).toBe('[d](../assets/doc.pdf "Title")');
    });

    it('leaves external, anchor, unknown and top-level links alone', () => {
        const src = '[a](https://x.com/assets/doc.pdf) [b](#h) [c](assets/missing.png) [d](mailto:a@b.c)';
        expect(rewriteAssetLinks(src, 2, assets)).toBe(src);
        expect(rewriteAssetLinks('![x](assets/doc.pdf)', 0, assets)).toBe('![x](assets/doc.pdf)');
    });
});

describe('regressions found in review', () => {
    it('converts frontmatter tags in CRLF files without touching other frontmatter values', () => {
        const src = '---\r\ntitle: "See #a.b"\r\ntags: [lang.ts, plain]\r\n---\r\nBody #x.y\r\n';
        expect(convertTags(src)).toBe('---\r\ntitle: "See #a.b"\r\ntags: [lang/ts, plain]\r\n---\r\nBody #x/y\r\n');
    });

    it('does not add a trailing newline after frontmatter-only content', () => {
        expect(convertTags('---\ntags: a.b\n---')).toBe('---\ntags: a/b\n---');
    });

    it('leaves text inside wikilinks and link destinations alone', () => {
        const src = 'see [[See #a.b]] and [t](x #a.b) and #real.tag';
        expect(convertTags(src)).toBe('see [[See #a.b]] and [t](x #a.b) and #real/tag');
    });

    it('keeps a #fragment or ?query on rewritten asset links', () => {
        const assets = new Set(['assets/doc.pdf']);
        expect(rewriteAssetLinks('[PDF](assets/doc.pdf#page=2)', 1, assets)).toBe('[PDF](../assets/doc.pdf#page=2)');
        expect(rewriteAssetLinks('[PDF](assets/doc.pdf?x=1)', 2, assets)).toBe('[PDF](../../assets/doc.pdf?x=1)');
    });

    it('does not rewrite asset links inside inline code or fenced code', () => {
        const assets = new Set(['assets/doc.pdf']);
        const src = ['`[a](assets/doc.pdf)` and [b](assets/doc.pdf)', '```', '[c](assets/doc.pdf)', '```'].join('\n');
        expect(rewriteAssetLinks(src, 1, assets)).toBe(
            ['`[a](assets/doc.pdf)` and [b](../assets/doc.pdf)', '```', '[c](assets/doc.pdf)', '```'].join('\n'),
        );
    });
});
