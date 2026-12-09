import * as fs from "node:fs";
import * as path from "node:path";
import { browser, expect } from "@wdio/globals";
import { describe, it } from "mocha";

// Runs the import in a real Obsidian with non-default settings:
// custom mapping rules, Preserve Original Filenames off, and the asset/tag switches off.

const FIXTURE = path.resolve("test/fixtures/dendron-vault");

interface FixtureFile {
    name: string;
    relPath: string;
    b64: string;
}

function readFixture(): FixtureFile[] {
    const out: FixtureFile[] = [];
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else {
                out.push({
                    name: entry.name,
                    relPath: path.join(path.basename(FIXTURE), path.relative(FIXTURE, full)).split(path.sep).join("/"),
                    b64: fs.readFileSync(full).toString("base64"),
                });
            }
        }
    };
    walk(FIXTURE);
    return out;
}

interface Settings {
    preserveOriginalNames: boolean;
    importAssets: boolean;
    convertTags: boolean;
    mappingRules: string;
}

async function importWith(settings: Settings, root: string): Promise<void> {
    const files = readFixture();
    await browser.executeObsidian(
        async ({ app }, files, settings, root) => {
            const plugin = (app as any).plugins.plugins["dendron-importer"];
            if (!plugin) throw new Error("dendron-importer plugin is not loaded");
            Object.assign(plugin.settings, settings);
            const list = files.map((f: { name: string; relPath: string; b64: string }) => {
                const bytes = Uint8Array.from(atob(f.b64), c => c.charCodeAt(0));
                const file = new File([bytes], f.name);
                Object.defineProperty(file, "webkitRelativePath", { value: f.relPath });
                return file;
            });
            await plugin.importFromDendron(list, root);
        },
        files,
        settings,
        root,
    );
}

async function listPaths(): Promise<string[]> {
    return browser.executeObsidian(({ app }) => app.vault.getFiles().map(f => f.path));
}

describe("custom mapping rules in a real Obsidian", () => {
    const ROOT = "Mapped";
    const DAILY = `${ROOT}/Journal/2023/01/15.md`;
    const PLAN = `${ROOT}/Work/Projects/alpha/plan.md`;

    before(async () => {
        await importWith(
            {
                preserveOriginalNames: false,
                importAssets: true,
                convertTags: true,
                mappingRules: "daily.journal => Journal\nprojects => Work/Projects\nbroken line without arrow",
            },
            ROOT,
        );
        await browser.waitUntil(
            async () =>
                browser.executeObsidian(({ app }, p) => {
                    const f = app.vault.getAbstractFileByPath(p);
                    return !!f && !!app.metadataCache.getFileCache(f as never)?.links?.length;
                }, DAILY),
            { timeout: 20000, timeoutMsg: "mapped daily note was not indexed" },
        );
    });

    it("places notes under the mapped folders with leaf names", async () => {
        const paths = await listPaths();
        expect(paths).toContain(DAILY);
        expect(paths).toContain(PLAN);
        expect(paths).toContain(`${ROOT}/top.md`);
        expect(paths.some(p => p.startsWith(`${ROOT}/daily/`))).toBe(false);
        expect(paths.some(p => p.startsWith(`${ROOT}/projects/`))).toBe(false);
    });

    it("rewrites wikilinks to the mapped paths and Obsidian resolves them to those exact files", async () => {
        const links = await browser.executeObsidian(({ app }, notes) => {
            const out: { note: string; link: string; target: string | null; text: string }[] = [];
            for (const p of notes) {
                const f = app.vault.getAbstractFileByPath(p);
                const cache = f ? app.metadataCache.getFileCache(f as never) : null;
                for (const l of cache?.links ?? []) {
                    out.push({
                        note: p,
                        link: l.link,
                        target: app.metadataCache.getFirstLinkpathDest(l.link.split("#")[0], p)?.path ?? null,
                        text: l.displayText ?? "",
                    });
                }
            }
            return out;
        }, [DAILY, PLAN]);
        expect(links.map(l => ({ note: l.note, link: l.link.split("#")[0], target: l.target }))).toEqual([
            { note: DAILY, link: "Work/Projects/alpha/plan", target: PLAN },
            { note: DAILY, link: "Work/Projects/alpha/plan", target: PLAN }, // the alias link
            { note: PLAN, link: "Journal/2023/01/15", target: DAILY },
        ]);
        // exact path, not just Obsidian's file-name fallback
        for (const l of links) expect(`${ROOT}/${l.link.split("#")[0]}.md`).toBe(l.target);
        // [[Plan page|projects.alpha.plan#goals]] keeps its alias as the display text
        expect(links.find(l => l.text === "Plan page")?.link).toBe("Work/Projects/alpha/plan#goals");
    });

    it("still converts tags and copies assets alongside the mapping", async () => {
        const tags = await browser.executeObsidian(({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            const cache = f ? app.metadataCache.getFileCache(f as never) : null;
            return (cache?.tags ?? []).map(t => t.tag);
        }, DAILY);
        expect(tags).toContain("#topic/sub");
        expect(await listPaths()).toContain(`${ROOT}/assets/images/plain.png`);
    });
});

describe("asset and tag switches off in a real Obsidian", () => {
    const ROOT = "Plain";
    const DAILY = `${ROOT}/daily/journal/2023/01/daily.journal.2023.01.15.md`;

    before(async () => {
        await importWith(
            { preserveOriginalNames: true, importAssets: false, convertTags: false, mappingRules: "" },
            ROOT,
        );
        await browser.waitUntil(
            async () =>
                browser.executeObsidian(({ app }, p) => {
                    const f = app.vault.getAbstractFileByPath(p);
                    return !!f && !!app.metadataCache.getFileCache(f as never)?.tags?.length;
                }, DAILY),
            { timeout: 20000, timeoutMsg: "daily note was not indexed" },
        );
    });

    it("copies no assets and leaves image links as they were", async () => {
        const paths = await listPaths();
        expect(paths.some(p => p.startsWith(`${ROOT}/assets/`))).toBe(false);
        const text = await browser.executeObsidian(async ({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            return f ? await app.vault.read(f as never) : "";
        }, DAILY);
        expect(text).toContain("![plain](assets/images/plain.png)");
        expect(text).not.toContain("../");
    });

    it("leaves Dendron tags unconverted", async () => {
        const result = await browser.executeObsidian(({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            const cache = f ? app.metadataCache.getFileCache(f as never) : null;
            return (cache?.tags ?? []).map(t => t.tag);
        }, DAILY);
        expect(result.some(t => t.includes("/"))).toBe(false);
        expect(result).toContain("#topic");
    });
});
