// Pure helpers for turning Dendron dot-notation notes into an Obsidian folder tree.
// No Obsidian API here so everything can be unit-tested with vitest.

export interface TargetPath {
    /** Folder relative to the import root, '' when the note sits at the top level. */
    folder: string;
    /** File name including the .md extension. */
    fileName: string;
}

/** A custom folder mapping: notes under the `from` hierarchy go to the `to` folder. */
export interface MappingRule {
    from: string[];
    to: string[];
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
 * Parse custom mapping rules, one per line: `daily.journal => Journal/Daily`.
 * The left side is a Dendron hierarchy prefix (dots), the right side a folder
 * path (slashes, may be empty for the import root). Blank lines and lines
 * starting with `#` are ignored. Invalid lines are reported, not applied.
 */
export function parseMappingRules(text: string): { rules: MappingRule[]; errors: string[] } {
    const rules: MappingRule[] = [];
    const errors: string[] = [];
    text.split('\n').forEach((raw, index) => {
        const line = raw.trim();
        if (line === '' || line.startsWith('#')) return;
        const arrow = line.indexOf('=>');
        if (arrow < 0) {
            errors.push(`Line ${index + 1}: expected "from => to"`);
            return;
        }
        const from = line.slice(0, arrow).trim().split('.').filter(s => s.length > 0);
        const to = line.slice(arrow + 2).trim().split('/').filter(s => s.length > 0).map(sanitize);
        if (from.length === 0) {
            errors.push(`Line ${index + 1}: nothing before "=>"`);
            return;
        }
        rules.push({ from, to });
    });
    return { rules, errors };
}

function findRule(segments: string[], rules: MappingRule[]): MappingRule | null {
    for (const rule of rules) {
        if (segments.length >= rule.from.length && rule.from.every((s, i) => segments[i] === s)) {
            return rule;
        }
    }
    return null;
}

/**
 * The single place that decides which folder a note goes to. Both the
 * written file path and rewritten wikilinks use it, so they cannot drift.
 * First matching rule wins.
 */
function folderSegmentsFor(segments: string[], rules: MappingRule[]): string[] {
    const rule = findRule(segments, rules);
    if (rule) {
        return [...rule.to, ...segments.slice(rule.from.length, -1).map(sanitize)];
    }
    const folders = segments.slice(0, -1).map(sanitize);
    // Obsidian's Daily notes plugin expects a lowercase `daily` folder.
    if (folders[0]?.toLowerCase() === 'daily') folders[0] = 'daily';
    return folders;
}

/**
 * Where a note should be written, relative to the import folder.
 * `a.b.c.md` -> folder `a/b`; the file is `c.md`, or keeps the full
 * `a.b.c.md` when preserveOriginalNames is on. Custom rules replace the
 * matched hierarchy prefix with their target folder.
 */
export function targetPath(
    fileName: string,
    preserveOriginalNames: boolean,
    rules: MappingRule[] = [],
): TargetPath | null {
    const segments = parseDendronName(fileName);
    if (!segments) return null;
    const folder = folderSegmentsFor(segments, rules).join('/');
    const leaf = segments[segments.length - 1];
    return {
        folder,
        fileName: preserveOriginalNames ? sanitize(fileName) : `${sanitize(leaf)}.md`,
    };
}

export interface WikilinkOptions {
    /**
     * Rewrite the target to its folder path (needed when notes are renamed to their
     * leaf name). When false only the alias order is fixed. Default true.
     */
    rewritePaths?: boolean;
    /**
     * Final link path (without `.md`) for notes whose file name had to change,
     * keyed by Dendron note name (`a.b.c`). Takes precedence over the computed path.
     */
    finalPaths?: Map<string, string>;
}

/**
 * Convert Dendron wikilinks to Obsidian form.
 *
 * Dendron writes aliases first, `[[alias|target]]`, but Obsidian writes the target
 * first, `[[target|alias]]`, so the alias is always moved to the end. With
 * `rewritePaths` (default) the target also becomes a path so it keeps resolving
 * when notes are renamed to their leaf name:
 *   [[a.b.c]]            -> [[a/b/c]]
 *   [[alias|a.b.c]]      -> [[a/b/c|alias]]
 *   [[a.b.c#anchor]]     -> [[a/b/c#anchor]]
 *   [[dendron://v/a.b]]  -> [[a/b]]
 * Embeds (![[...]]) are handled the same way. Targets without dots are
 * untouched unless a custom mapping rule or a final path applies to them.
 */
export function rewriteWikilinks(
    content: string,
    rules: MappingRule[] = [],
    options: WikilinkOptions = {},
): string {
    const rewritePaths = options.rewritePaths !== false;
    return content.replace(/\[\[([^[\]\n]+)\]\]/g, (_match, inner: string) => {
        const pipe = inner.indexOf('|');
        const alias = pipe >= 0 ? inner.slice(0, pipe) : '';
        let target = pipe >= 0 ? inner.slice(pipe + 1) : inner;

        const hash = target.indexOf('#');
        const anchor = hash >= 0 ? target.slice(hash) : '';
        if (hash >= 0) target = target.slice(0, hash);

        target = target.replace(/^dendron:\/\/[^/]+\//, '');
        const segments = target.split('.').filter(s => s.length > 0);
        let path = target;
        if (rewritePaths && segments.length > 0) {
            const override = options.finalPaths?.get(segments.join('.'));
            if (override !== undefined) {
                path = override;
            } else if (target.includes('.') || findRule(segments, rules)) {
                path = [...folderSegmentsFor(segments, rules), sanitize(segments[segments.length - 1])].join('/');
            }
        }
        return `[[${path}${anchor}${alias ? `|${alias}` : ''}]]`;
    });
}

// ---------------------------------------------------------------- tags

const TAG_TOKEN = /^[\p{L}\p{N}_\-/.]+$/u;

function dotsToSlashes(tag: string): string {
    const segments = tag.split('.');
    if (segments.length < 2 || segments.some(s => s.length === 0)) return tag;
    if (segments.every(s => /^\d+$/.test(s))) return tag;
    return segments.join('/');
}

function convertFrontmatterTags(lines: string[]): string[] {
    const out: string[] = [];
    let inList = false;
    for (const line of lines) {
        const scalar = /^(tags:\s*)(.*?)\s*$/.exec(line);
        if (scalar) {
            inList = false;
            const value = scalar[2];
            if (value === '') {
                inList = true;
                out.push(line);
            } else if (value.startsWith('[') && value.endsWith(']')) {
                const items = value.slice(1, -1).split(',').map(s => s.trim());
                const safe = items.every(i => i === '' || /^["']?[\p{L}\p{N}_\-/.]+["']?$/u.test(i));
                out.push(
                    safe
                        ? `${scalar[1]}[${items.map(i => i.replace(/[\p{L}\p{N}_\-/.]+/u, dotsToSlashes)).join(', ')}]`
                        : line,
                );
            } else if (TAG_TOKEN.test(value)) {
                out.push(`${scalar[1]}${dotsToSlashes(value)}`);
            } else {
                out.push(line);
            }
            continue;
        }
        const item = /^(\s*-\s+)(\S+)\s*$/.exec(line);
        if (inList && item && TAG_TOKEN.test(item[2])) {
            out.push(`${item[1]}${dotsToSlashes(item[2])}`);
            continue;
        }
        if (!/^\s*-\s/.test(line)) inList = false;
        out.push(line);
    }
    return out;
}

const HASHTAG = /(^|\s)#([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+)(?![\p{L}\p{N}_/-])/gu;

function convertInlineTags(line: string): string {
    // Leave inline code spans, [[wikilinks]] and (link destinations) alone.
    return line
        .split(/(`[^`\n]*`|\[\[[^\]\n]*\]\]|\]\([^)\n]*\))/)
        .map((part, i) =>
            i % 2 === 1
                ? part
                : part.replace(HASHTAG, (m, lead: string, tag: string) => `${lead}#${dotsToSlashes(tag)}`),
        )
        .join('');
}

/**
 * Convert Dendron tags to Obsidian tags: hierarchy dots become slashes
 * (`#lang.ts` -> `#lang/ts`) in inline hashtags and in frontmatter `tags:`.
 * Skips fenced code, inline code, headings, links and anchors; frontmatter
 * shapes it cannot read safely are left untouched.
 */
export function convertTags(content: string): string {
    const lines = content.split('\n');
    let start = 0;
    const result: string[] = [];

    // Frontmatter delimiters may end in \r (CRLF files); detect them and keep the line endings.
    if (lines[0].replace(/\r$/, '') === '---') {
        const end = lines.findIndex((line, i) => i > 0 && line.replace(/\r$/, '') === '---');
        if (end > 0) {
            const inner = lines.slice(1, end);
            const converted = convertFrontmatterTags(inner.map(l => l.replace(/\r$/, '')));
            result.push(
                lines[0],
                ...converted.map((l, i) => (inner[i].endsWith('\r') ? `${l}\r` : l)),
                lines[end],
            );
            start = end + 1;
        }
    }

    if (result.length > 0 && start >= lines.length) return result.join('\n');
    const rest = transformOutsideCode(lines.slice(start).join('\n'), convertInlineTags);
    return result.length > 0 ? `${result.join('\n')}\n${rest}` : rest;
}

/**
 * Apply `fn` to every line of `content` except fenced code blocks. Callers that need
 * to skip inline code spans handle that inside `fn` (see convertInlineTags).
 */
function transformOutsideCode(content: string, fn: (line: string) => string): string {
    let fence: string | null = null;
    return content
        .split('\n')
        .map(line => {
            const marker = /^\s*(```|~~~)/.exec(line);
            if (marker) {
                if (fence === null) fence = marker[1];
                else if (marker[1] === fence) fence = null;
                return line;
            }
            return fence === null ? fn(line) : line;
        })
        .join('\n');
}

// -------------------------------------------------------------- assets

function isHidden(parts: string[]): boolean {
    return parts.some(p => p.startsWith('.'));
}

/**
 * Path of a picked file relative to the picked vault folder, as segments.
 * `webkitRelativePath` starts with the picked folder's own name; drop it.
 */
export function relativeParts(relPath: string): string[] {
    const parts = relPath.split('/').filter(p => p.length > 0);
    return parts.length > 1 ? parts.slice(1) : parts;
}

/** Dendron keeps attachments under the vault's top-level `assets/` folder. */
export function isAssetPath(parts: string[]): boolean {
    if (parts.length < 2 || parts[0] !== 'assets' || isHidden(parts)) return false;
    return !parts[parts.length - 1].toLowerCase().endsWith('.schema.yml');
}

function safeDecode(value: string): string {
    try {
        return decodeURI(value);
    } catch {
        return value;
    }
}

/**
 * Notes move from the vault root into nested folders, so relative links to
 * imported assets need `../` once per folder level. Handles `assets/x`,
 * `./assets/x`, `/assets/x`, `<...>` wrapped and %20 encoded paths, and
 * `"title"` suffixes. External links, anchors and unknown paths are left alone.
 */
export function rewriteAssetLinks(content: string, depth: number, assets: Set<string>): string {
    if (depth <= 0 || assets.size === 0) return content;
    const up = '../'.repeat(depth);
    const rewriteLine = (line: string): string =>
        // inline code spans are odd-numbered parts and stay as written
        line
            .split(/(`[^`\n]*`)/)
            .map((part, i) =>
                i % 2 === 1
                    ? part
                    : part.replace(
                          /(!?\[[^\]\n]*\])\((<[^>\n]+>|[^)\s]+)(\s+"[^"\n]*")?\)/g,
                          (match, label: string, rawTarget: string, title: string | undefined) => {
                              const wrapped = rawTarget.startsWith('<');
                              const target = wrapped ? rawTarget.slice(1, -1) : rawTarget;
                              if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return match;
                              // keep a trailing #fragment or ?query (for example a PDF page) out of the match
                              const cut = target.search(/[#?]/);
                              const pathPart = cut >= 0 ? target.slice(0, cut) : target;
                              const suffix = cut >= 0 ? target.slice(cut) : '';
                              const trimmed = pathPart.replace(/^\.?\//, '');
                              if (!assets.has(safeDecode(trimmed))) return match;
                              const next = `${up}${trimmed}${suffix}`;
                              return `${label}(${wrapped ? `<${next}>` : next}${title ?? ''})`;
                          },
                      ),
            )
            .join('');
    return transformOutsideCode(content, rewriteLine);
}
