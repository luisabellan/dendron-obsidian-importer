import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { browser, expect, $$ } from "@wdio/globals";
import { describe, it, before, after } from "mocha";

// Android only: pick the notes through the REAL system file picker and import them.
// The picker on Android is a plain multi-file chooser (it ignores webkitdirectory), so a
// user selects the notes of one folder; files in other folders (assets/) cannot be added.

const ADB = path.join(process.env.ANDROID_HOME ?? "", "platform-tools", "adb");
const DEVICE_VAULT = "/sdcard/Download/dendron-vault";
const NOTES = ["daily.journal.2023.01.15.md", "projects.alpha.plan.md", "top.md", "root.md"];
const WEBVIEW = "WEBVIEW_md.obsidian";

async function tap(selector: string): Promise<void> {
    await (await browser.$(`android=${selector}`)).click();
    await browser.pause(1500);
}

// The picker reopens where it was last used, so the path to the vault folder varies by run.
async function tapIfPresent(selector: string): Promise<void> {
    const el = await browser.$(`android=${selector}`);
    if (await el.isExisting()) {
        await el.click();
        await browser.pause(1500);
    }
}

describe("Android: real file picker", function () {
    before(async function () {
        if (!browser.isAndroid) this.skip();
        execFileSync(ADB, ["shell", "rm", "-rf", DEVICE_VAULT]);
        execFileSync(ADB, ["push", path.resolve("test/fixtures/dendron-vault"), "/sdcard/Download/"]);
    });

    after(async () => {
        if (browser.isAndroid) await browser.switchContext(WEBVIEW);
    });

    it("selects the notes in the system picker and imports them", async () => {
        await browser.switchContext(WEBVIEW);
        await browser.executeObsidian(({ app }) => {
            (app as any).commands.executeCommandById("dendron-importer:import-dendron-vault");
        });
        await browser.waitUntil(async () => (await $$(".modal input[type=file]")).length === 1, { timeout: 10000 });

        // a real tap on the native control opens Android's document picker
        await browser.switchContext("NATIVE_APP");
        await tap('new UiSelector().text("No file chosen")');
        await tapIfPresent('new UiSelector().description("Show roots")');
        await tap('new UiSelector().textContains("sdk_gphone").instance(0)');
        await tap('new UiSelector().text("Download").instance(0)');
        await tap('new UiSelector().text("dendron-vault").instance(0)');

        // long-press selects the first note, a tap adds each of the others
        const first = await browser.$(`android=new UiSelector().text("${NOTES[0]}")`);
        await browser.execute("mobile: longClickGesture", { elementId: first.elementId });
        await browser.pause(1200);
        for (const name of NOTES.slice(1)) await tap(`new UiSelector().text("${name}")`);
        await tap('new UiSelector().text("Select")');

        // back in Obsidian: the dialog received the chosen notes
        await browser.switchContext(WEBVIEW);
        await browser.waitUntil(
            async () => String(await (await $$(".modal .setting-item-description div"))[0].getProperty("textContent")).includes("4 files found"),
            { timeout: 15000, timeoutMsg: "the dialog did not receive the picked notes" },
        );
        const label = String(await (await $$(".modal .setting-item-description div"))[0].getProperty("textContent"));
        expect(label).toBe("4 files found (4 markdown)");

        const destination = (await $$(".modal input[type=text]"))[0];
        await destination.setValue("Android Pick");
        await browser.execute((e: HTMLElement) => e.click(), (await $$(".modal button.mod-cta"))[0] as unknown as HTMLElement);

        const base = "Android Pick";
        await browser.waitUntil(
            async () => browser.executeObsidian(({ app }, p) => !!app.vault.getAbstractFileByPath(p), `${base}/top.md`),
            { timeout: 20000, timeoutMsg: "importing the picked notes produced nothing" },
        );
        const paths = await browser.executeObsidian(({ app }) => app.vault.getFiles().map(f => f.path));
        // the hierarchy comes from the note names, so it survives even without folder paths
        expect(paths).toContain(`${base}/daily/journal/2023/01/daily.journal.2023.01.15.md`);
        expect(paths).toContain(`${base}/projects/alpha/projects.alpha.plan.md`);
        expect(paths).toContain(`${base}/top.md`);
        expect(paths).not.toContain(`${base}/root.md`);
        // assets live in a different folder and cannot be picked together with the notes
        expect(paths.some(p => p.startsWith(`${base}/assets/`))).toBe(false);
    });
});
