import * as path from "path";
import { parseObsidianVersions } from "wdio-obsidian-service";
import { env } from "process";

// Obsidian is downloaded into this directory (gitignored) and run in a sandbox.
const cacheDir = path.resolve(".obsidian-cache");

// By default test an old public release near manifest.json's minAppVersion (1.4.0 itself
// is only downloadable with an Obsidian Insiders account) and the latest release.
// Override with OBSIDIAN_VERSIONS, for example OBSIDIAN_VERSIONS="latest/latest".
const versions = await parseObsidianVersions(
    env.OBSIDIAN_VERSIONS ?? "1.4.16/earliest latest/latest",
    { cacheDir },
);

export const config: WebdriverIO.Config = {
    runner: "local",
    framework: "mocha",
    specs: ["./test/specs/**/*.e2e.ts"],
    maxInstances: Number(env.WDIO_MAX_INSTANCES || 2),

    capabilities: versions.map<WebdriverIO.Capabilities>(([appVersion, installerVersion]) => ({
        browserName: "obsidian",
        "wdio:obsidianOptions": {
            appVersion,
            installerVersion,
            plugins: ["."],
            vault: "test/vaults/empty",
        },
    })),

    services: ["obsidian"],
    reporters: ["obsidian"],
    mochaOpts: { ui: "bdd", timeout: 120 * 1000 },
    waitforInterval: 250,
    waitforTimeout: 15 * 1000,
    logLevel: "warn",
    cacheDir,
    injectGlobals: false,
};
