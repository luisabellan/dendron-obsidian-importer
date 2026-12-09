import * as path from "path";
import { parseObsidianVersions } from "wdio-obsidian-service";
import { env } from "process";

// Obsidian is downloaded into this directory (gitignored) and run in a sandbox.
const cacheDir = path.resolve(".obsidian-cache");

// manifest.json says minAppVersion 1.4.0, but 1.4.0 to 1.4.4 are Insiders-only downloads,
// so the oldest version we can install is 1.4.5. Test that and the latest release.
// Override with OBSIDIAN_VERSIONS, for example OBSIDIAN_VERSIONS="latest/latest".
// Set OBSIDIAN_SKIP_MOBILE=1 to skip the emulated mobile runs.
const versions = await parseObsidianVersions(
    env.OBSIDIAN_VERSIONS ?? "1.4.5/earliest latest/latest",
    { cacheDir },
);

const desktop = versions.map<WebdriverIO.Capabilities>(([appVersion, installerVersion]) => ({
    browserName: "obsidian",
    "wdio:obsidianOptions": {
        appVersion,
        installerVersion,
        plugins: ["."],
        vault: "test/vaults/empty",
    },
}));

// Obsidian's mobile UI, emulated on desktop (phone-sized viewport, mobile layout).
const mobile = versions.map<WebdriverIO.Capabilities>(([appVersion, installerVersion]) => ({
    browserName: "obsidian",
    "wdio:obsidianOptions": {
        appVersion,
        installerVersion,
        emulateMobile: true,
        plugins: ["."],
        vault: "test/vaults/empty",
    },
    "goog:chromeOptions": {
        mobileEmulation: { deviceMetrics: { width: 390, height: 844 } },
    },
}));

export const config: WebdriverIO.Config = {
    runner: "local",
    framework: "mocha",
    specs: ["./test/specs/**/*.e2e.ts"],
    maxInstances: Number(env.WDIO_MAX_INSTANCES || 2),

    capabilities: env.OBSIDIAN_ONLY_MOBILE ? mobile : env.OBSIDIAN_SKIP_MOBILE ? desktop : [...desktop, ...mobile],

    services: ["obsidian"],
    reporters: ["obsidian"],
    mochaOpts: { ui: "bdd", timeout: 120 * 1000 },
    waitforInterval: 250,
    waitforTimeout: 15 * 1000,
    logLevel: "warn",
    cacheDir,
    injectGlobals: false,
};
