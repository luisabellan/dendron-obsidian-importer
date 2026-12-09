// Pure helpers for turning Dendron dot-notation notes into an Obsidian folder tree.
// No Obsidian API here so everything can be unit-tested with vitest.

export interface TargetPath {
    /** Folder relative to the import root, '' when the note sits at the top level. */
    folder: string;
    /** File name including the .md extension. */
    fileName: string;
}

const ILLEGAL_CHARS = /[\\/:*?"<>|]/g;

function sanitize(segment: string): string {
    return segment.replace(ILLEGAL_CHARS, '-');
}

/**
 * Split a Dendron file name into its hierarchy segments.
 * Returns null for anything that is not an importable note
 * (non-.md files, root.md, empty names).
 */
export function parseDendronName(fileName: string): string[] | null {
    if (!fileName.toLowerCase().endsWith('.md')) return null;
    const base = fileName.slice(0, -3);
    if (base === '' || base === 'root') return null;
    const segments = base.split('.').filter(s => s.length > 0);
    return segments.length > 0 ? segments : null;
}

/**
 * Where a note should be written, relative to the import folder.
 * `a.b.c.md` -> folder `a/b`; the file is `c.md`, or keeps the full
 * `a.b.c.md` when preserveOriginalNames is on.
 */
export function targetPath(fileName: string, preserveOriginalNames: boolean): TargetPath | null {
    const segments = parseDendronName(fileName);
    if (!segments) return null;
    // Obsidian's Daily notes plugin expects a lowercase `daily` folder.
    if (segments[0].toLowerCase() === 'daily') segments[0] = 'daily';
    const folder = segments.slice(0, -1).map(sanitize).join('/');
    const leaf = segments[segments.length - 1];
    return {
        folder,
        fileName: preserveOriginalNames ? sanitize(fileName) : `${sanitize(leaf)}.md`,
    };
}

/**
 * Rewrite Dendron wikilinks to Obsidian path form so they keep resolving
 * when notes are renamed to their leaf name:
 *   [[a.b.c]]            -> [[a/b/c]]
 *   [[alias|a.b.c]]      -> [[alias|a/b/c]]
 *   [[a.b.c#anchor]]     -> [[a/b/c#anchor]]
 *   [[dendron://v/a.b]]  -> [[a/b]]
 * Embeds (![[...]]) are handled the same way. Targets without dots are untouched.
 */
export function rewriteWikilinks(content: string): string {
    return content.replace(/\[\[([^[\]\n]+)\]\]/g, (match, inner: string) => {
        const pipe = inner.indexOf('|');
        const alias = pipe >= 0 ? inner.slice(0, pipe + 1) : '';
        let target = pipe >= 0 ? inner.slice(pipe + 1) : inner;

        const hash = target.indexOf('#');
        const anchor = hash >= 0 ? target.slice(hash) : '';
        if (hash >= 0) target = target.slice(0, hash);

        target = target.replace(/^dendron:\/\/[^/]+\//, '');
        if (!target.includes('.')) return match;

        const path = target.split('.').filter(s => s.length > 0).map(sanitize).join('/');
        return `[[${alias}${path}${anchor}]]`;
    });
}
