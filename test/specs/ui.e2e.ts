import * as fs from "node:fs";
import * as path from "node:path";
import { browser, expect, $, $$ } from "@wdio/globals";
import { describe, it, beforeEach } from "mocha";

// Drives the plugin's real UI in a real Obsidian: the settings tab and the import dialog.
// On newer Obsidian the settings window opens as a popout, so the tests switch windows.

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

async function mainHandle(): Promise<string> {
    return (await browser.getWindowHandles())[0];
}

async function pluginSettings(): Promise<Record<string, unknown>> {
    await browser.switchToWindow(await mainHandle());
    return browser.executeObsidian(({ app }) => {
        const plugin = (app as any).plugins.plugins["dendron-importer"];
        return { ...plugin.settings };
    });
}

async function savedSettings(): Promise<Record<string, unknown>> {
    await browser.switchToWindow(await mainHandle());
    return browser.executeObsidian(async ({ app }) => {
        const plugin = (app as any).plugins.plugins["dendron-importer"];
        return (await plugin.loadData()) ?? {};
    });
}

async function resetSettings(): Promise<void> {
    await browser.switchToWindow(await mainHandle());
    await browser.executeObsidian(async ({ app }) => {
        const plugin = (app as any).plugins.plugins["dendron-importer"];
        plugin.settings = {
            defaultImportFolder: "Imported from Dendron",
            preserveOriginalNames: true,
            importAssets: true,
            convertTags: true,
            mappingRules: "",
        };
        await plugin.saveSettings();
    });
}

async function closeUi(): Promise<void> {
    await browser.switchToWindow(await mainHandle());
    await browser.executeObsidian(({ app }) => {
        (app as any).setting?.close();
    });
    // dialogs close on Escape
    for (let i = 0; i < 4 && (await $$(".modal-container")).length > 0; i++) {
        await browser.keys(["Escape"]);
        await browser.pause(200);
    }
    await browser.waitUntil(async () => (await $$(".modal-container")).length === 0, {
        timeout: 5000,
        timeoutMsg: "dialog did not close",
    });
}

/** Text of an element even when it is scrolled out of view (phone layout). */
async function textOf(el: WebdriverIO.Element): Promise<string> {
    return String(await el.getProperty("textContent")).trim();
}

/** Click through the page, which also works for controls outside the visible viewport. */
async function click(el: WebdriverIO.Element): Promise<void> {
    await browser.execute((e: HTMLElement) => e.click(), el as unknown as HTMLElement);
}

/** The .setting-item row whose name matches, inside the given container selector. */
async function settingRow(container: string, name: string): Promise<WebdriverIO.Element> {
    const rows = await $$(`${container} .setting-item`);
    for (const row of rows) {
        const text = await textOf(await row.$(".setting-item-name"));
        if (text === name) return row;
    }
    throw new Error(`no setting named "${name}" in ${container}`);
}

/** Open the plugin's settings tab and switch to whichever window it rendered in. */
async function openPluginSettings(): Promise<void> {
    let attempts = 0;
    await browser.waitUntil(
        async () => {
            if (attempts++ % 8 === 0) {
                // (re)issue the open now and then; right after a close it can be ignored
                await browser.switchToWindow(await mainHandle());
                await browser.executeObsidian(({ app }) => {
                    (app as any).setting.open();
                    (app as any).setting.openTabById("dendron-importer");
                });
            }
            for (const handle of await browser.getWindowHandles()) {
                await browser.switchToWindow(handle);
                if ((await $$(".vertical-tab-content .setting-item")).length >= 5) return true;
            }
            return false;
        },
        { timeout: 20000, interval: 500, timeoutMsg: "plugin settings did not render in any window" },
    );
}

describe("settings tab", () => {
    beforeEach(async () => {
        await closeUi();
        await resetSettings();
        await openPluginSettings();
    });

    it("shows all five settings", async () => {
        const names: string[] = [];
        for (const row of await $$(".vertical-tab-content .setting-item")) {
            names.push(await textOf(await row.$(".setting-item-name")));
        }
        expect(names).toEqual([
            "Default Import Folder",
            "Preserve Original Filenames",
            "Import assets",
            "Convert tags",
            "Custom mapping rules",
        ]);
    });

    it("toggles save to the plugin settings and to disk", async () => {
        for (const [name, key] of [
            ["Preserve Original Filenames", "preserveOriginalNames"],
            ["Import assets", "importAssets"],
            ["Convert tags", "convertTags"],
        ] as const) {
            await openPluginSettings();
            const row = await settingRow(".vertical-tab-content", name);
            await click(await row.$(".checkbox-container"));
            await browser.waitUntil(async () => (await pluginSettings())[key] === false, {
                timeoutMsg: `${name} did not turn off`,
            });
            await browser.waitUntil(async () => (await savedSettings())[key] === false, {
                timeoutMsg: `${name} was not saved`,
            });
        }
    });

    it("saves the default folder and the mapping rules, and flags a bad rule", async () => {
        const folder = await settingRow(".vertical-tab-content", "Default Import Folder");
        const folderInput = await folder.$("input");
        await folderInput.scrollIntoView();
        await folderInput.setValue("My Dendron");
        const rules = await settingRow(".vertical-tab-content", "Custom mapping rules");
        const rulesInput = await rules.$("textarea");
        await rulesInput.scrollIntoView();
        await rulesInput.setValue("daily.journal => Journal\nthis line has no arrow");
        // the bad rule is reported inline (our own warning on old Obsidian, the validate hook on 1.13+)
        await browser.waitUntil(async () => (await textOf(rules)).includes("Line 2"), {
            timeoutMsg: "bad mapping rule was not flagged",
        });
        const warning = await textOf(rules);

        await browser.waitUntil(
            async () => {
                const s = await savedSettings();
                return s.defaultImportFolder === "My Dendron" && String(s.mappingRules).includes("daily.journal => Journal");
            },
            { timeoutMsg: "folder and rules were not saved" },
        );
        expect(warning).toContain("Line 2");
    });
});

describe("import dialog", () => {
    beforeEach(async () => {
        await closeUi();
        await resetSettings();
        await browser.switchToWindow(await mainHandle());
        await browser.executeObsidian(({ app }) => {
            (app as any).commands.executeCommandById("dendron-importer:import-dendron-vault");
        });
        await browser.waitUntil(async () => (await $$(".modal input[type=file]")).length === 1, {
            timeout: 10000,
            timeoutMsg: "import dialog did not open",
        });
    });

    it("opens from the command with the expected controls and defaults", async () => {
        const names: string[] = [];
        for (const row of await $$(".modal .setting-item")) {
            names.push(await textOf(await row.$(".setting-item-name")));
        }
        expect(names).toEqual([
            "Dendron vault folder",
            "Import Destination",
            "Preserve Original Filenames",
            "Import assets",
            "Convert tags",
        ]);
        expect(await textOf((await $$(".modal .setting-item-description"))[0])).toContain("Pick the folder");
        expect(String(await (await $$(".modal input[type=text]"))[0].getProperty("value"))).toBe("Imported from Dendron");
    });

    it("the folder input is a directory picker", async () => {
        const attrs = await browser.execute(() => {
            const input = document.querySelector(".modal input[type=file]") as HTMLInputElement;
            return { dir: input.hasAttribute("webkitdirectory"), multiple: input.multiple };
        });
        expect(attrs).toEqual({ dir: true, multiple: true });
    });

    it("refuses to import until a folder is picked", async () => {
        await click((await $$(".modal button.mod-cta"))[0]);
        await browser.waitUntil(
            async () => {
                const notices = await $$(".notice");
                for (const n of notices) {
                    if ((await textOf(n)).includes("pick your Dendron vault folder")) return true;
                }
                return false;
            },
            { timeoutMsg: "no 'pick your folder' notice" },
        );
        expect((await $$(".modal input[type=file]")).length).toBe(1); // dialog stays open
    });

    it("importing from the dialog runs the real import with the dialog's choices", async () => {
        const files = readFixture();
        const markdown = files.filter(f => f.name.endsWith(".md")).length;
        // Stand in for the OS folder dialog (which cannot be automated): hand the input a
        // folder's worth of files that carry webkitRelativePath, then fire the real change event.
        await browser.executeObsidian(async (_ctx, files) => {
            const input = document.querySelector(".modal input[type=file]") as HTMLInputElement;
            const list = files.map((f: { name: string; relPath: string; b64: string }) => {
                const bytes = Uint8Array.from(atob(f.b64), c => c.charCodeAt(0));
                const file = new File([bytes], f.name);
                Object.defineProperty(file, "webkitRelativePath", { value: f.relPath });
                return file;
            });
            Object.defineProperty(input, "files", { value: list, configurable: true });
            input.dispatchEvent(new Event("change"));
        }, files);
        expect(await textOf((await $$(".modal .setting-item-description div"))[0])).toBe(
            `${files.length} files found (${markdown} markdown)`,
        );

        // choose a destination and turn assets off in the dialog
        const destination = (await $$(".modal input[type=text]"))[0];
        await destination.scrollIntoView();
        await destination.setValue("From Dialog");
        const assetsRow = await settingRow(".modal", "Import assets");
        await click(await assetsRow.$(".checkbox-container"));
        await click((await $$(".modal button.mod-cta"))[0]);

        await browser.waitUntil(
            async () => browser.executeObsidian(({ app }) => !!app.vault.getAbstractFileByPath("From Dialog/top.md")),
            { timeout: 15000, timeoutMsg: "dialog import produced no notes" },
        );
        const paths = await browser.executeObsidian(({ app }) => app.vault.getFiles().map(f => f.path));
        expect(paths).toContain("From Dialog/daily/journal/2023/01/daily.journal.2023.01.15.md");
        expect(paths.some(p => p.startsWith("From Dialog/assets/"))).toBe(false); // the dialog's switch was honoured
        // the dialog closed itself (it can take a moment to leave the page, especially on the phone layout)
        await browser.waitUntil(async () => (await $$(".modal input[type=file]")).length === 0, {
            timeout: 5000,
            timeoutMsg: "the dialog did not close itself after importing",
        });
    });
});
