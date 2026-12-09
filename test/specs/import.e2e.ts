import * as fs from "node:fs";
import * as path from "node:path";
import { browser, expect } from "@wdio/globals";
import { describe, it, before } from "mocha";

// Imports a Dendron fixture vault through the real plugin inside a real Obsidian,
// then checks what Obsidian itself makes of the result.

const FIXTURE = path.resolve("test/fixtures/dendron-vault");
const ROOT = "Imported";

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

const DAILY = `${ROOT}/daily/journal/2023/01/daily.journal.2023.01.15.md`;
const PLAN = `${ROOT}/projects/alpha/projects.alpha.plan.md`;
const TOP = `${ROOT}/top.md`;

describe("Dendron import in a real Obsidian", () => {
    before(async () => {
        const files = readFixture();
        await browser.executeObsidian(async ({ app }, files) => {
            const plugin = (app as any).plugins.plugins["dendron-importer"];
            if (!plugin) throw new Error("dendron-importer plugin is not loaded");
            const list = files.map((f: { name: string; relPath: string; b64: string }) => {
                const bytes = Uint8Array.from(atob(f.b64), c => c.charCodeAt(0));
                const file = new File([bytes], f.name);
                Object.defineProperty(file, "webkitRelativePath", { value: f.relPath });
                return file;
            });
            await plugin.importFromDendron(list, "Imported");
        }, files);

        // wait for Obsidian to finish indexing the imported notes
        await browser.waitUntil(
            async () =>
                browser.executeObsidian(({ app }, p) => {
                    const f = app.vault.getAbstractFileByPath(p);
                    return !!f && !!app.metadataCache.getFileCache(f)?.embeds?.length;
                }, DAILY),
            { timeout: 20000, timeoutMsg: "daily note was not indexed" },
        );
    });

    it("writes notes into the dot-notation folders and copies the assets", async () => {
        const paths = await browser.executeObsidian(({ app }) => app.vault.getFiles().map(f => f.path));
        for (const expected of [
            DAILY,
            PLAN,
            TOP,
            `${ROOT}/assets/images/plain.png`,
            `${ROOT}/assets/images/red dot.png`,
        ]) {
            expect(paths).toContain(expected);
        }
        expect(paths).not.toContain(`${ROOT}/root.md`);
    });

    it("keeps image bytes intact", async () => {
        const size = await browser.executeObsidian(async ({ app }) => {
            const f = app.vault.getAbstractFileByPath("Imported/assets/images/plain.png");
            return f ? (await app.vault.readBinary(f)).byteLength : -1;
        });
        const original = fs.statSync(path.join(FIXTURE, "assets/images/plain.png")).size;
        expect(size).toBe(original);
    });

    it("converts tags and Obsidian indexes them as nested tags", async () => {
        const tags = await browser.executeObsidian(({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            const cache = f ? app.metadataCache.getFileCache(f) : null;
            const inline = (cache?.tags ?? []).map(t => t.tag);
            const fm = cache?.frontmatter?.tags ?? [];
            return { inline, fm };
        }, DAILY);
        expect(tags.inline).toContain("#topic/sub");
        expect(tags.fm).toContain("lang/ts");
    });

    it("resolves every rewritten asset embed to a real file", async () => {
        const resolved = await browser.executeObsidian(({ app }, notes) => {
            const out: { note: string; link: string; target: string | null }[] = [];
            for (const p of notes) {
                const f = app.vault.getAbstractFileByPath(p);
                const cache = f ? app.metadataCache.getFileCache(f) : null;
                for (const e of cache?.embeds ?? []) {
                    const dest = f ? app.metadataCache.getFirstLinkpathDest(e.link, f.path) : null;
                    out.push({ note: p, link: e.link, target: dest?.path ?? null });
                }
            }
            return out;
        }, [DAILY, PLAN, TOP]);
        console.log("embeds:", JSON.stringify(resolved));
        expect(resolved.length).toBeGreaterThanOrEqual(5);
        const unresolved = resolved.filter(r => r.target === null);
        expect(unresolved).toEqual([]);
        for (const r of resolved) expect(r.target).toMatch(/^Imported\/assets\/images\/(plain|red dot)\.png$/);
    });

    // Obsidian also falls back to matching by file name, so it resolves links with the wrong
    // number of ../ (even ones that escape the vault). Resolve each link by plain path rules,
    // as GitHub or VS Code would, and require it to land on the file Obsidian found.
    it("writes asset links that are correct as plain relative paths too", async () => {
        const embeds = await browser.executeObsidian(({ app }, notes) => {
            const out: { note: string; link: string; target: string | null }[] = [];
            for (const p of notes) {
                const f = app.vault.getAbstractFileByPath(p);
                const cache = f ? app.metadataCache.getFileCache(f as never) : null;
                for (const e of cache?.embeds ?? []) {
                    const dest = f ? app.metadataCache.getFirstLinkpathDest(e.link, p) : null;
                    out.push({ note: p, link: e.link, target: dest?.path ?? null });
                }
            }
            return out;
        }, [DAILY, PLAN, TOP]);
        expect(embeds.length).toBeGreaterThanOrEqual(5);
        for (const e of embeds) {
            const plain = path.posix.normalize(path.posix.join(path.posix.dirname(e.note), e.link));
            expect(plain).toBe(e.target);
        }
    });

    it("renders the images in reading view", async () => {
        for (const p of [DAILY, PLAN, TOP]) {
            await browser.executeObsidian(async ({ app }, notePath) => {
                const f = app.vault.getAbstractFileByPath(notePath);
                if (!f) throw new Error("missing " + notePath);
                const leaf = app.workspace.getLeaf(true);
                await leaf.openFile(f, { state: { mode: "preview" } });
            }, p);
            const expectedImages = p === DAILY ? 3 : 1;
            await browser.waitUntil(
                async () =>
                    (await browser.execute(
                        () => document.querySelectorAll(".workspace-leaf.mod-active .markdown-preview-view img").length,
                    )) >= expectedImages,
                { timeout: 15000, timeoutMsg: `images did not appear in ${p}` },
            );
            await browser.pause(500);
            const imgs = await browser.execute(() =>
                Array.from(document.querySelectorAll(".workspace-leaf.mod-active .markdown-preview-view img")).map(i => ({
                    src: i.getAttribute("src"),
                    loaded: (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0,
                })),
            );
            console.log("images in", p, JSON.stringify(imgs));
            expect(imgs.filter(i => !i.loaded)).toEqual([]);
        }
    });

    it("alias links point at the note and show the alias text, not the other way round", async () => {
        const links = await browser.executeObsidian(({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            const cache = f ? app.metadataCache.getFileCache(f as never) : null;
            return (cache?.links ?? []).map(l => ({
                link: l.link,
                text: l.displayText ?? "",
                target: app.metadataCache.getFirstLinkpathDest(l.link.split("#")[0], p)?.path ?? null,
            }));
        }, DAILY);
        // Dendron wrote [[Plan page|projects.alpha.plan#goals]]; Obsidian needs [[projects.alpha.plan#goals|Plan page]]
        const alias = links.find(l => l.text === "Plan page");
        expect(alias).toBeDefined();
        expect(alias?.link).toBe("projects.alpha.plan#goals");
        expect(alias?.target).toBe(PLAN);
        // and no link is aimed at the alias text itself
        expect(links.some(l => l.link === "Plan page")).toBe(false);
    });

    it("rewrites wikilinks only when names are not preserved (links resolve by name here)", async () => {
        const target = await browser.executeObsidian(({ app }, p) => {
            const f = app.vault.getAbstractFileByPath(p);
            const cache = f ? app.metadataCache.getFileCache(f) : null;
            const link = cache?.links?.[0]?.link ?? "";
            return app.metadataCache.getFirstLinkpathDest(link, p)?.path ?? null;
        }, DAILY);
        expect(target).toBe(PLAN);
    });
});
