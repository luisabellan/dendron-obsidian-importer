// The import flow, free of the Obsidian API so it can be tested end to end
// against an in-memory vault. main.ts adapts the real vault and File objects.

import {
    MappingRule,
    TargetPath,
    convertTags,
    isAssetPath,
    parseMappingRules,
    relativeParts,
    rewriteAssetLinks,
    rewriteWikilinks,
    targetPath,
} from './convert';

export interface VaultLike {
    exists(path: string): boolean;
    createFolder(path: string): Promise<void>;
    create(path: string, text: string): Promise<void>;
    createBinary(path: string, data: ArrayBuffer): Promise<void>;
}

export interface ImportFile {
    /** File name only, e.g. `a.b.c.md`. */
    name: string;
    /** Path as picked: starts with the picked folder's name, e.g. `vault/a.b.c.md`. */
    relPath: string;
    text(): Promise<string>;
    arrayBuffer(): Promise<ArrayBuffer>;
}

export interface ImportOptions {
    preserveOriginalNames: boolean;
    importAssets: boolean;
    convertTags: boolean;
    mappingRules: string;
}

export interface ImportResult {
    imported: number;
    assets: number;
    skipped: number;
    ignored: number;
    /** Notes that kept their full name because another note would have used the same path. */
    renamed: number;
    ruleErrors: string[];
}

function joinPath(...parts: string[]): string {
    return parts.join('/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
}

async function ensureFolder(vault: VaultLike, folderPath: string): Promise<void> {
    let current = '';
    for (const part of folderPath.split('/').filter(p => p.length > 0)) {
        current = current ? `${current}/${part}` : part;
        if (!vault.exists(current)) await vault.createFolder(current);
    }
}

export async function runImport(
    files: ImportFile[],
    root: string,
    options: ImportOptions,
    vault: VaultLike,
): Promise<ImportResult> {
    const { preserveOriginalNames: preserve } = options;
    const parsed = parseMappingRules(options.mappingRules);
    const rules: MappingRule[] = parsed.rules;
    const result: ImportResult = {
        imported: 0,
        assets: 0,
        skipped: 0,
        ignored: 0,
        renamed: 0,
        ruleErrors: parsed.errors,
    };

    // Assets: files under the vault's top-level assets/ folder.
    const assetFiles = new Map<string, ImportFile>();
    if (options.importAssets) {
        for (const file of files) {
            const parts = relativeParts(file.relPath);
            if (isAssetPath(parts)) assetFiles.set(parts.join('/'), file);
        }
    }
    const assetPaths = new Set(assetFiles.keys());

    for (const [rel, file] of assetFiles) {
        const filePath = joinPath(root, rel);
        if (vault.exists(filePath)) {
            result.skipped++;
            continue;
        }
        try {
            const data = await file.arrayBuffer();
            await ensureFolder(vault, filePath.slice(0, filePath.lastIndexOf('/')));
            await vault.createBinary(filePath, data);
            result.assets++;
        } catch (error) {
            console.error('Could not import asset', rel, error);
            result.skipped++;
        }
    }

    // Decide every note's destination up front. With leaf names (and especially custom
    // rules) two notes can map to the same path, which would silently drop the second one;
    // such notes keep their full Dendron name instead, and links use the same final paths.
    const plans = new Map<ImportFile, TargetPath>();
    const byPath = new Map<string, ImportFile[]>();
    for (const file of files) {
        const hidden = file.relPath.split('/').some(part => part.startsWith('.'));
        const target = hidden ? null : targetPath(file.name, preserve, rules);
        if (!target) continue;
        plans.set(file, target);
        const key = `${target.folder}/${target.fileName}`.toLowerCase();
        const group = byPath.get(key);
        if (group) group.push(file);
        else byPath.set(key, [file]);
    }
    for (const group of byPath.values()) {
        if (group.length < 2) continue;
        for (const file of group) {
            const full = targetPath(file.name, true, rules);
            if (full) {
                plans.set(file, full);
                result.renamed++;
            }
        }
    }
    const finalPaths = new Map<string, string>();
    for (const [file, target] of plans) {
        finalPaths.set(
            file.name.replace(/\.md$/i, ''),
            `${target.folder ? `${target.folder}/` : ''}${target.fileName.replace(/\.md$/i, '')}`,
        );
    }

    for (const file of files) {
        const target = plans.get(file);
        if (!target) {
            if (!assetPaths.has(relativeParts(file.relPath).join('/'))) result.ignored++;
            continue;
        }

        const folderPath = joinPath(root, target.folder);
        const filePath = joinPath(folderPath, target.fileName);
        if (vault.exists(filePath)) {
            result.skipped++;
            continue;
        }

        try {
            let text = await file.text();
            // always fix alias order (Dendron [[alias|target]] -> Obsidian [[target|alias]]);
            // rewrite targets to paths only when notes were renamed to their leaf names
            text = rewriteWikilinks(text, rules, { rewritePaths: !preserve, finalPaths });
            if (options.convertTags) text = convertTags(text);
            if (options.importAssets) {
                const depth = target.folder ? target.folder.split('/').length : 0;
                text = rewriteAssetLinks(text, depth, assetPaths);
            }
            await ensureFolder(vault, folderPath);
            await vault.create(filePath, text);
            result.imported++;
        } catch (error) {
            console.error('Could not import', file.relPath, error);
            result.skipped++;
        }
    }

    return result;
}
