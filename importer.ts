// The import flow, free of the Obsidian API so it can be tested end to end
// against an in-memory vault. main.ts adapts the real vault and File objects.

import {
    MappingRule,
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
    const result: ImportResult = { imported: 0, assets: 0, skipped: 0, ignored: 0, ruleErrors: parsed.errors };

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

    for (const file of files) {
        const hidden = file.relPath.split('/').some(part => part.startsWith('.'));
        const target = hidden ? null : targetPath(file.name, preserve, rules);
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
            if (!preserve) text = rewriteWikilinks(text, rules);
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
