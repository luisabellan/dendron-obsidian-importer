import * as path from "path";
import { parseObsidianVersions } from "wdio-obsidian-service";
import { env } from "process";

// Runs the end-to-end specs against the real Obsidian Android app in an Android emulator.
// Needs the Android SDK (ANDROID_HOME) and an AVD; set ANDROID_AVD to its name
// (default "Medium_Phone"). Appium starts the emulator itself, which can take minutes.
// Obsidian beta versions are not available for the Android app.

const cacheDir = path.resolve(".obsidian-cache");

const versions = await parseObsidianVersions(env.OBSIDIAN_MOBILE_VERSIONS ?? env.OBSIDIAN_VERSIONS ?? "latest/latest", {
    cacheDir,
});

export const config: WebdriverIO.Config = {
    runner: "local",
    framework: "mocha",
    specs: ["./test/specs/**/*.e2e.ts"],

    maxInstances: 1, // parallel tests do not work under Appium
    // The emulator and UiAutomator2 server occasionally die mid-run; retry the spec file with a new session.
    specFileRetries: 2,
    specFileRetriesDelay: 20,
    hostname: env.APPIUM_HOST || "localhost",
    port: parseInt(env.APPIUM_PORT || "4723"),

    capabilities: versions.map<WebdriverIO.Capabilities>(([appVersion]) => ({
        browserName: "obsidian",
        browserVersion: appVersion,
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        "appium:avd": env.ANDROID_AVD || "Medium_Phone",
        // faster tests; wdio-obsidian-service resets Obsidian when needed
        "appium:noReset": true,
        "appium:adbExecTimeout": 60 * 1000,
        // The emulator can crash while saving its quick-boot snapshot on shutdown (a bad
        // function call in its network simulator). We never need the snapshot, so skip it.
        "appium:avdArgs": ["-no-snapshot-save", "-no-audio"],
        "appium:avdLaunchTimeout": 300 * 1000,
        "appium:avdReadyTimeout": 300 * 1000,
        "wdio:obsidianOptions": {
            plugins: ["."],
            vault: "test/vaults/empty",
        },
    })),

    services: [
        "obsidian",
        ["appium", { args: { allowInsecure: "*:chromedriver_autodownload,*:adb_shell" } }],
    ],
    reporters: ["obsidian"],
    mochaOpts: { ui: "bdd", timeout: 180 * 1000 },
    waitforInterval: 250,
    waitforTimeout: 15 * 1000,
    logLevel: "warn",
    cacheDir,
    injectGlobals: false,
};
