import { describe, expect, it } from 'vitest';
import { ImportFile, ImportOptions, VaultLike, runImport } from './importer';

/** In-memory vault that records what the importer writes. */
class FakeVault implements VaultLike {
    folders = new Set<string>();
    texts = new Map<string, string>();
    binaries = new Map<string, Uint8Array>();

    constructor(existing: string[] = []) {
        for (const path of existing) this.texts.set(path, 'existing');
    }

    exists(path: string): boolean {
        return this.folders.has(path) || this.texts.has(path) || this.binaries.has(path);
    }
    async createFolder(path: string): Promise<void> {
        this.folders.add(path);
    }
    async create(path: string, text: string): Promise<void> {
        this.texts.set(path, text);
    }
    async createBinary(path: string, data: ArrayBuffer): Promise<void> {
        this.binaries.set(path, new Uint8Array(data));
    }
}

function note(relPath: string, content: string): ImportFile {
    return {
        name: relPath.split('/').pop() ?? relPath,
        relPath,
        text: async () => content,
        arrayBuffer: async () => new TextEncoder().encode(content).buffer as ArrayBuffer,
    };
}

function asset(relPath: string, bytes: number[]): ImportFile {
    return {
        name: relPath.split('/').pop() ?? relPath,
        relPath,
        text: async () => '',
        arrayBuffer: async () => new Uint8Array(bytes).buffer as ArrayBuffer,
    };
}

const BASE: ImportOptions = {
    preserveOriginalNames: true,
    importAssets: true,
    convertTags: true,
    mappingRules: '',
};

const ROOT = 'Imported';

describe('asset import (end to end)', () => {
    const png = [137, 80, 78, 71, 0, 255, 128];

    function vaultFiles(): ImportFile[] {
        return [
            note('vault/daily.journal.2023.01.15.md', '![shot](assets/images/shot.png)\n[doc](./assets/doc.pdf)'),
            note('vault/top.md', '![x](assets/images/shot.png)'),
            asset('vault/assets/images/shot.png', png),
            asset('vault/assets/doc.pdf', [1, 2, 3]),
            asset('vault/assets/.hidden/secret.png', [9]),
            asset('vault/other/loose.png', [7]),
            note('vault/root.md', 'ignored'),
        ];
    }

    it('copies assets byte for byte under the import folder', async () => {
        const vault = new FakeVault();
        const result = await runImport(vaultFiles(), ROOT, BASE, vault);
        expect(Array.from(vault.binaries.get('Imported/assets/images/shot.png') ?? [])).toEqual(png);
        expect(Array.from(vault.binaries.get('Imported/assets/doc.pdf') ?? [])).toEqual([1, 2, 3]);
        expect(vault.binaries.size).toBe(2);
        expect(result.assets).toBe(2);
        expect(vault.folders.has('Imported/assets/images')).toBe(true);
    });

    it('does not import hidden or non-assets-folder files', async () => {
        const vault = new FakeVault();
        const result = await runImport(vaultFiles(), ROOT, BASE, vault);
        expect(vault.exists('Imported/assets/.hidden/secret.png')).toBe(false);
        expect(vault.exists('Imported/other/loose.png')).toBe(false);
        // loose.png, secret.png and root.md
        expect(result.ignored).toBe(3);
    });

    it('rewrites links with ../ per folder level and leaves top-level notes alone', async () => {
        const vault = new FakeVault();
        await runImport(vaultFiles(), ROOT, BASE, vault);
        expect(vault.texts.get('Imported/daily/journal/2023/01/daily.journal.2023.01.15.md')).toBe(
            '![shot](../../../../assets/images/shot.png)\n[doc](../../../../assets/doc.pdf)',
        );
        expect(vault.texts.get('Imported/top.md')).toBe('![x](assets/images/shot.png)');
    });

    it('rewritten links point at files that were actually written', async () => {
        const vault = new FakeVault();
        await runImport(vaultFiles(), ROOT, BASE, vault);
        const path = 'Imported/daily/journal/2023/01/daily.journal.2023.01.15.md';
        const link = /!\[shot\]\(([^)]+)\)/.exec(vault.texts.get(path) ?? '')?.[1] ?? '';
        const segments = path.split('/').slice(0, -1);
        for (const part of link.split('/')) {
            if (part === '..') segments.pop();
            else segments.push(part);
        }
        expect(vault.binaries.has(segments.join('/'))).toBe(true);
    });

    it('does nothing for assets when the setting is off', async () => {
        const vault = new FakeVault();
        const result = await runImport(vaultFiles(), ROOT, { ...BASE, importAssets: false }, vault);
        expect(vault.binaries.size).toBe(0);
        expect(result.assets).toBe(0);
        expect(vault.texts.get('Imported/daily/journal/2023/01/daily.journal.2023.01.15.md')).toBe(
            '![shot](assets/images/shot.png)\n[doc](./assets/doc.pdf)',
        );
    });

    it('never overwrites an existing asset', async () => {
        const vault = new FakeVault(['Imported/assets/doc.pdf']);
        const result = await runImport(vaultFiles(), ROOT, BASE, vault);
        expect(vault.binaries.has('Imported/assets/doc.pdf')).toBe(false);
        expect(vault.texts.get('Imported/assets/doc.pdf')).toBe('existing');
        expect(result.skipped).toBe(1);
        expect(result.assets).toBe(1);
    });
});

describe('tag conversion (end to end)', () => {
    const content = '---\ntags: [lang.ts, plain]\n---\nUses #lang.ts and #plain.\n```\n#code.tag\n```';

    it('converts inline and frontmatter tags in the written note', async () => {
        const vault = new FakeVault();
        await runImport([note('vault/a.b.md', content)], ROOT, BASE, vault);
        expect(vault.texts.get('Imported/a/a.b.md')).toBe(
            '---\ntags: [lang/ts, plain]\n---\nUses #lang/ts and #plain.\n```\n#code.tag\n```',
        );
    });

    it('leaves content untouched when the setting is off', async () => {
        const vault = new FakeVault();
        await runImport([note('vault/a.b.md', content)], ROOT, { ...BASE, convertTags: false }, vault);
        expect(vault.texts.get('Imported/a/a.b.md')).toBe(content);
    });
});

describe('custom mapping rules (end to end)', () => {
    const rules = 'daily.journal => Journal\nprojects => Work/Projects\n# comment\nbroken line';

    const files = [
        note('vault/daily.journal.2023.01.15.md', 'Link [[projects.alpha.plan]] and [[daily.journal]]'),
        note('vault/daily.journal.md', 'index'),
        note('vault/projects.alpha.plan.md', 'plan'),
        note('vault/other.thing.md', 'other'),
    ];

    it('places notes under the mapped folders (names preserved)', async () => {
        const vault = new FakeVault();
        const result = await runImport(files, ROOT, { ...BASE, mappingRules: rules }, vault);
        expect(vault.texts.has('Imported/Journal/2023/01/daily.journal.2023.01.15.md')).toBe(true);
        expect(vault.texts.has('Imported/Journal/daily.journal.md')).toBe(true);
        expect(vault.texts.has('Imported/Work/Projects/alpha/projects.alpha.plan.md')).toBe(true);
        expect(vault.texts.has('Imported/other/other.thing.md')).toBe(true);
        expect(result.ruleErrors).toHaveLength(1);
        expect(result.imported).toBe(4);
    });

    it('wikilinks resolve to the written files when names are not preserved', async () => {
        const vault = new FakeVault();
        await runImport(files, ROOT, { ...BASE, preserveOriginalNames: false, mappingRules: rules }, vault);
        expect(vault.texts.has('Imported/Journal/2023/01/15.md')).toBe(true);
        expect(vault.texts.has('Imported/Journal/journal.md')).toBe(true);
        expect(vault.texts.has('Imported/Work/Projects/alpha/plan.md')).toBe(true);

        const body = vault.texts.get('Imported/Journal/2023/01/15.md') ?? '';
        const links = Array.from(body.matchAll(/\[\[([^\]]+)\]\]/g)).map(m => m[1]);
        expect(links).toEqual(['Work/Projects/alpha/plan', 'Journal/journal']);
        for (const link of links) {
            expect(vault.texts.has(`${ROOT}/${link}.md`)).toBe(true);
        }
    });

    it('imports with the default layout when there are no rules', async () => {
        const vault = new FakeVault();
        await runImport(files, ROOT, BASE, vault);
        expect(vault.texts.has('Imported/daily/journal/2023/01/daily.journal.2023.01.15.md')).toBe(true);
        expect(vault.texts.has('Imported/other/other.thing.md')).toBe(true);
    });
});

describe('all three together', () => {
    it('imports a mixed vault and reports accurate counts', async () => {
        const vault = new FakeVault(['Imported/Journal/daily.journal.md']);
        const result = await runImport(
            [
                note('vault/daily.journal.md', 'existing note is skipped'),
                note('vault/daily.journal.2023.md', '#year.2023x ![i](assets/i.png)'),
                asset('vault/assets/i.png', [1]),
                asset('vault/readme.txt', [2]),
            ],
            ROOT,
            { ...BASE, mappingRules: 'daily.journal => Journal' },
            vault,
        );
        expect(vault.texts.get('Imported/Journal/daily.journal.md')).toBe('existing');
        expect(vault.texts.get('Imported/Journal/daily.journal.2023.md')).toBe('#year/2023x ![i](../assets/i.png)');
        expect(vault.binaries.has('Imported/assets/i.png')).toBe(true);
        expect(result).toEqual({ imported: 1, assets: 1, skipped: 1, ignored: 1, renamed: 0, ruleErrors: [] });
    });
});

describe('regressions found in review (end to end)', () => {
    it('fixes alias order for every setting, with paths only when names are not preserved', async () => {
        const body = 'See [[Plan page|projects.alpha.plan#goals]] and [[projects.alpha.plan]].';
        const notes = [note('vault/a.md', body), note('vault/projects.alpha.plan.md', 'plan')];

        const keep = new FakeVault();
        await runImport(notes, ROOT, BASE, keep);
        expect(keep.texts.get('Imported/a.md')).toBe(
            'See [[projects.alpha.plan#goals|Plan page]] and [[projects.alpha.plan]].',
        );

        const short = new FakeVault();
        await runImport(notes, ROOT, { ...BASE, preserveOriginalNames: false }, short);
        expect(short.texts.get('Imported/a.md')).toBe(
            'See [[projects/alpha/plan#goals|Plan page]] and [[projects/alpha/plan]].',
        );
    });

    it('never drops a note when two notes map to the same path', async () => {
        const vault = new FakeVault();
        const result = await runImport(
            [
                note('vault/a.task.md', 'first'),
                note('vault/b.task.md', 'second'),
                note('vault/index.md', '[[a.task]] [[Other|b.task]]'),
            ],
            ROOT,
            { ...BASE, preserveOriginalNames: false, mappingRules: 'a => Archive\nb => Archive' },
            vault,
        );
        expect(vault.texts.get('Imported/Archive/a.task.md')).toBe('first');
        expect(vault.texts.get('Imported/Archive/b.task.md')).toBe('second');
        expect(vault.texts.has('Imported/Archive/task.md')).toBe(false);
        expect(vault.texts.get('Imported/index.md')).toBe('[[Archive/a.task]] [[Archive/b.task|Other]]');
        expect(result).toMatchObject({ imported: 3, skipped: 0, renamed: 2 });
    });

    it('treats paths that differ only in case as the same path', async () => {
        const vault = new FakeVault();
        const result = await runImport(
            [note('vault/a.Task.md', 'one'), note('vault/b.task.md', 'two')],
            ROOT,
            { ...BASE, preserveOriginalNames: false, mappingRules: 'a => X\nb => X' },
            vault,
        );
        expect(vault.texts.size).toBe(2);
        expect(result.renamed).toBe(2);
    });

    it('does not rename anything when there is no clash', async () => {
        const vault = new FakeVault();
        const result = await runImport(
            [note('vault/a.task.md', 'x'), note('vault/b.job.md', 'y')],
            ROOT,
            { ...BASE, preserveOriginalNames: false },
            vault,
        );
        expect(vault.texts.has('Imported/a/task.md')).toBe(true);
        expect(vault.texts.has('Imported/b/job.md')).toBe(true);
        expect(result.renamed).toBe(0);
    });
});
