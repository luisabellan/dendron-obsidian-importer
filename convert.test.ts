import { describe, expect, it } from 'vitest';
import { parseDendronName, rewriteWikilinks, targetPath } from './convert';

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

    it('keeps aliases', () => {
        expect(rewriteWikilinks('[[My note|a.b.c]]')).toBe('[[My note|a/b/c]]');
    });

    it('keeps anchors', () => {
        expect(rewriteWikilinks('[[a.b.c#intro]]')).toBe('[[a/b/c#intro]]');
        expect(rewriteWikilinks('[[alias|a.b.c#intro]]')).toBe('[[alias|a/b/c#intro]]');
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
