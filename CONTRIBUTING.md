# Contributing to Dendron Importer

Thanks for helping. Bug reports, fixes and ideas are all welcome.

## Reporting issues

Open an [issue](https://github.com/luisabellan/dendron-obsidian-importer/issues) with:

- your Obsidian version and platform (desktop or mobile),
- the plugin version,
- an example of the Dendron file names or content that went wrong (anonymise anything private),
- what you expected and what happened. The import notice and the developer console (Ctrl/Cmd+Shift+I) help.

## Setup

You need Node.js and [pnpm](https://pnpm.io). The repo uses pnpm only.

```bash
git clone https://github.com/luisabellan/dendron-obsidian-importer.git
cd dendron-obsidian-importer
pnpm install
```

To try the plugin, build it and copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/dendron-importer/`, or clone the repo there. Then reload Obsidian and enable the plugin. Use a test vault, not your real one.

## Commands

```bash
pnpm dev     # rebuild main.js on change
pnpm test    # unit tests (vitest)
pnpm build   # type-check and production build
pnpm test:e2e  # end-to-end tests in a real, sandboxed Obsidian (needs a build; downloads about 1.5 GB into .obsidian-cache the first time)
```

The end-to-end tests import a fixture Dendron vault (`test/fixtures/dendron-vault`) through the real plugin and check what Obsidian does with it: the folders and files written, the assets and images, tags, mapping rules, and the plugin's own screens (the settings tab and the import dialog). They download Obsidian into a gitignored cache and never touch your own vaults. Run `pnpm build` first, because the tests load the built `main.js`.

By default every spec runs on Obsidian 1.4.5 (the oldest version that can be installed without an Insiders account; the manifest's minimum is 1.4.0) and on the latest release, each on the desktop layout and on the emulated phone layout. Narrow it with `OBSIDIAN_VERSIONS="latest/latest"`, `OBSIDIAN_SKIP_MOBILE=1` or `OBSIDIAN_ONLY_MOBILE=1`, and run one spec with `pnpm exec wdio run ./wdio.conf.mts --spec test/specs/ui.e2e.ts`. The native operating-system folder dialog cannot be automated on desktop, so the dialog tests hand the folder input a folder's worth of files and fire its real change event instead.

`pnpm test:e2e:android` runs the same specs in the real Obsidian Android app inside an Android emulator. It needs the Android SDK (`ANDROID_HOME`) and an AVD (set `ANDROID_AVD`, default `Medium_Phone`); Appium starts the emulator, which can take a few minutes the first time.

## Where things live

- `convert.ts`: pure conversion logic (name parsing, mapping rules, wikilinks, tags, asset links). No Obsidian API, so it is unit-tested directly.
- `convert.test.ts`: tests for everything in `convert.ts`.
- `importer.ts`: the import flow (assets, tags, mapping rules, overwrite protection), written against a small vault interface instead of the Obsidian API.
- `importer.test.ts`: end-to-end tests that run the import against an in-memory vault.
- `main.ts`: the plugin UI and settings, and the adapter from Obsidian's vault and `File` objects to `importer.ts`.

Put new conversion behaviour in `convert.ts` or `importer.ts` with tests, and keep `main.ts` thin.

## Making a change

1. Fork the repo and create a branch from `development` (for example `feat/short-name` or `fix/short-name`).
2. Make your change and add or update tests.
3. Run `pnpm test` and `pnpm build`; both must pass.
4. Commit `main.js` if the build changed it. It is committed so the repo matches what is released.
5. Open a pull request against `development` (not `main`) and describe what changed and how you tested it. If you could not test it in a real Obsidian vault, say so.

Guidelines:

- Do not use Obsidian APIs newer than `minAppVersion` in `manifest.json` (currently 1.4.0), unless you guard them or raise the minimum in the same change.
- Follow the [Obsidian plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines). Avoid `any`, floating promises and heading elements created by hand.
- Never overwrite existing user notes or files.
- Do not commit `node_modules`.

## Branches and releases

- `development` is where work lands. Feature and fix branches start from it and are merged back into it by pull request.
- `main` only moves at release time. The maintainer merges `development` into `main` with a release pull request, so `main` always matches the latest release. `main` stays the repository's default branch because the Obsidian directory reads `manifest.json` from it.
- Releases are made by the maintainer. A tag such as `1.2.0` (matching `manifest.json`) on `main` triggers a workflow that builds, attests and publishes `main.js`, `manifest.json` and `styles.css`.
- Urgent fixes to a released version can be branched from `main`, merged into `main`, and then merged back into `development`.

## Conduct

Be kind and assume good faith. Keep discussion on the technical problem.
