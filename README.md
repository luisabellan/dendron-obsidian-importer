# Dendron Importer

A plugin that helps you import your notes from Dendron vault with automatic folder structure conversion from dot-notation hierarchy to traditional folder organization.

> **🔄 Looking for the reverse?** Check out our [**Obsidian Dendron Importer VS Code Extension**](https://github.com/luisabellan/obsidian-dendron-importer) that imports Obsidian vaults into Dendron with automatic folder-to-dot-notation conversion!

## Features

- 📂 **Reads your vault** - pick your Dendron folder and every `.md` note is imported
- 🗂️ **Dot-notation to folders** - `a.b.c.md` is written under `a/b/`
- 🔗 **Links keep working** - full names are kept by default; or use short names and links are rewritten to path form
- 🛡️ **Never overwrites** - notes that already exist in the destination are skipped and counted
- 🖼️ **Assets come along** - files in the vault's `assets/` folder are copied and links to them are fixed
- 🏷️ **Tags converted** - Dendron hierarchy tags (`#a.b`) become Obsidian nested tags (`#a/b`)
- 🧭 **Custom mapping rules** - choose which folder a branch of your hierarchy lands in
- ↔️ **Aliases fixed** - Dendron's `[[alias|note]]` becomes Obsidian's `[[note|alias]]`
- 🧪 **Tested in real Obsidian** - end-to-end tests run on the desktop layout, the phone layout and the Android app

## Installation

Requires Obsidian 1.4.0 or later.

### From the community directory (recommended)

1. Open the [Dendron Importer listing](https://community.obsidian.md/plugins/dendron-importer) and choose **Add to Obsidian**, or search for "Dendron Importer" in Settings > Community plugins.
2. Install and enable the plugin.

### Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/luisabellan/dendron-obsidian-importer/releases).
2. Put them in your vault's plugins folder:
   ```
   VaultFolder/.obsidian/plugins/dendron-importer/
   ```
3. Reload Obsidian and enable the plugin in Settings > Community plugins.

## Usage

1. Open the import dialog: click the download icon in the ribbon, or run "Import from Dendron Vault" from the Command Palette.
2. Click the folder picker and choose the folder that holds your Dendron `.md` files.
3. Choose the destination folder in your Obsidian vault (default `Imported from Dendron`).
4. Click **Import**. A final notice reports how many notes and assets were imported, how many were skipped, and how many other files were ignored.

The picker uses your system's file dialog and reads the files in the browser, so it never writes outside your Obsidian vault.

**On desktop** you pick the whole Dendron folder, so notes and the `assets/` folder come along.

**On Android** the system picker is a multi-file chooser and cannot select a folder. Select your `.md` notes (long-press one, then tap the others) and import them: the folder hierarchy still comes from the note names. Files in `assets/` live in a different folder, so they cannot be picked together with the notes and are not imported on Android; images stay as links. Importing from the desktop avoids this. iOS has not been tested.

### Conversion rules

- Each dot in a note name becomes a folder level; the last part is the note.
- Notes are `.md` files. `root.md`, `*.schema.yml` and hidden folders (such as `.git`) are ignored. Other files are ignored too, except those under `assets/` (see below).
- Note contents and frontmatter are copied as they are, except for the conversions described below: alias order in wikilinks, wikilink path rewriting (**Preserve Original Filenames** off), tag conversion and asset link fixing.
- Folder names are the dot segments as written; characters Obsidian does not allow in names (`\ / : * ? " < > |`) become `-`.
- A note that already exists at the target path is never overwritten.

### Preserve Original Filenames

| Setting | `snippets.sql-server.foo.md` is written to | Links |
|---------|--------------------------------------------|-------|
| On (default) | `snippets/sql-server/snippets.sql-server.foo.md` | `[[snippets.sql-server.foo]]` still resolves, no rewriting |
| Off | `snippets/sql-server/foo.md` | `[[snippets.sql-server.foo]]` becomes `[[snippets/sql-server/foo]]` |

Link forms handled when rewriting: `[[a.b.c]]`, `[[alias|a.b.c]]`, `[[a.b.c#anchor]]`, embeds (`![[a.b.c]]`) and `[[dendron://vault/a.b.c]]`.

Aliases are converted in both modes. Dendron writes the alias first, `[[Plan page|projects.alpha.plan]]`, but Obsidian writes the target first, so the importer turns it into `[[projects.alpha.plan|Plan page]]` (or `[[projects/alpha/plan|Plan page]]` with **Preserve Original Filenames** off). Anchors stay with the target: `[[Plan page|a.b#goals]]` becomes `[[a/b#goals|Plan page]]`.

If two notes would end up at the same path, for example `a.task` and `b.task` both mapped to `Archive`, neither is dropped: they keep their full names (`Archive/a.task.md`, `Archive/b.task.md`), links to them follow, and the final notice says how many kept their full name.

## Settings

Access plugin settings via **Settings > Dendron Importer**:

- **Default Import Folder** - Base folder for imports
- **Preserve Original Filenames** - Keep full Dendron names (on) or use only the last part and rewrite links (off)
- **Import assets** - Copy the vault's `assets/` folder and fix links to it (on by default)
- **Convert tags** - Turn Dendron hierarchy tags into Obsidian nested tags (on by default)
- **Custom mapping rules** - One rule per line, described below

### Assets

Dendron keeps attachments in the vault's top-level `assets/` folder. With **Import assets** on, every file under it (hidden files and `*.schema.yml` excluded) is copied to the same path under the import folder, for example `assets/images/a.png` becomes `Imported from Dendron/assets/images/a.png`. Existing files are never overwritten.

Because notes move from the vault root into nested folders, relative links need a `../` for each folder level. The importer rewrites Markdown links and images that point to a copied asset: `![x](assets/a.png)` in `a/b/note.md` becomes `![x](../../assets/a.png)`. It handles `assets/...`, `./assets/...`, `/assets/...`, `<...>` wrapped paths, `%20`-encoded paths and `"title"` suffixes. External links, anchors and links to files that were not copied are left alone. HTML `<img>` tags are not rewritten.

Obsidian itself does not need the `../`: it also matches links by file name, so it resolved asset links with the wrong number of `../` (even ones that escape the vault) in the end-to-end tests on Obsidian 1.4.16 and 1.15.1. The rewrite is there so the links are also correct as plain relative paths for GitHub, VS Code and other Markdown tools.

### Tags

With **Convert tags** on, hierarchy dots become slashes because Obsidian nests tags with `/`: `#lang.ts` becomes `#lang/ts`. This applies to inline hashtags and to `tags:` in frontmatter (a single value, `[a.b, c]` or a `- a.b` list). Fenced code, inline code, headings, links and anchors are skipped, and frontmatter in any other shape is left untouched.

### Custom mapping rules

Rules say where a branch of your hierarchy goes. One per line, `Dendron prefix => folder`:

```
daily.journal => Journal
projects => Work/Projects
```

- `daily.journal.2023.01.15.md` is written under `Journal/2023/01/` instead of `daily/journal/2023/01/`.
- A note whose name equals the prefix (`daily.journal.md`) goes into the target folder.
- The first matching rule wins. Lines starting with `#` and blank lines are ignored. A line that is not valid is reported in the settings and skipped.
- With **Preserve Original Filenames** off, wikilinks are rewritten to the mapped path, so links keep pointing at the right note.

## Example

Dendron vault:
```
vault/
├── daily.journal.2023.01.15.md
├── snippets.sql-server.foo.md
├── snippets.sql-server.bar.md
├── snippets.git.rebase.md
└── root.md
```

Obsidian result with the default settings:
```
Imported from Dendron/
├── daily/journal/2023/01/daily.journal.2023.01.15.md
└── snippets/
    ├── git/snippets.git.rebase.md
    └── sql-server/
        ├── snippets.sql-server.foo.md
        └── snippets.sql-server.bar.md
```

`root.md` is ignored.

## Development

### Setup

```bash
# Clone the repository
git clone https://github.com/luisabellan/dendron-obsidian-importer.git
cd dendron-obsidian-importer

# Install dependencies
pnpm install

# Start development mode
pnpm dev

# Run the unit and in-memory import tests (vitest)
pnpm test

# Run the end-to-end tests in a real, sandboxed Obsidian (build first)
pnpm build && pnpm test:e2e

# Run them in the Android app in an emulator (needs the Android SDK)
pnpm test:e2e:android
```

The end-to-end tests import a fixture Dendron vault and check what Obsidian itself does with it: folders and files, assets and images, tags, aliases, mapping rules, and the settings tab and import dialog. By default they run on Obsidian 1.4.5 (the oldest version installable without an Insiders account) and the latest, each on the desktop layout and the emulated phone layout, and the first run downloads about 1.5 GB of Obsidian into a gitignored cache. See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

### Building

```bash
# Build for production
pnpm build
```

### Project Structure

```
dendron-obsidian-importer/
├── main.ts                # Plugin UI, settings and adapter to Obsidian's vault
├── convert.ts             # Pure name, link, alias, tag and asset conversion
├── convert.test.ts        # Unit tests (vitest)
├── importer.ts            # Import flow, testable without Obsidian
├── importer.test.ts       # Import tests on an in-memory vault
├── test/
│   ├── fixtures/          # Fixture Dendron vault used by the end-to-end tests
│   ├── vaults/            # Empty Obsidian vault the tests start from
│   └── specs/             # End-to-end specs (real Obsidian, phone layout, Android)
├── wdio.conf.mts          # End-to-end config: desktop and emulated phone
├── wdio.android.conf.mts  # End-to-end config: Android emulator
├── CONTRIBUTING.md        # How to contribute, branches and releases
├── manifest.json          # Plugin metadata
├── styles.css             # Plugin styles
├── package.json           # Dependencies
├── tsconfig.json          # TypeScript config
├── esbuild.config.mjs     # Build configuration
└── versions.json          # Version history
```

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for the full guide. In short:

1. Fork the repository
2. Create a feature branch from `development`
3. Make your changes
4. Add tests if applicable, and run `pnpm test` and `pnpm build`
5. Open a pull request against `development`

Work lands on `development`. `main` only moves at release time, when the maintainer merges `development` into `main` and tags the release.

### Roadmap

Asset import, tag conversion and custom mapping rules are done. Known gaps and ideas:

- [ ] **Assets on Android** - the Android picker cannot select a folder, so `assets/` cannot be imported there; options are a second "pick attachments" step or importing images from the notes' own folder
- [ ] **HTML images** - rewrite `<img src="assets/...">` tags like Markdown images
- [ ] **Dendron user tags** - convert `@name` user tags
- [ ] **Skip or merge rules** - mapping rules that ignore a branch of the hierarchy
- [ ] **Native desktop folder dialog** - the end-to-end tests give the folder input its files directly because the operating-system dialog cannot be automated on desktop (Android's real picker is driven)
- [ ] **iOS** - not tested
- [ ] **Obsidian 1.4.0 to 1.4.4** - the oldest tested version is 1.4.5; 1.4.0 to 1.4.4 need an Insiders download

## Troubleshooting

**Nothing was imported** - Pick the folder that directly contains the `.md` files (in a Dendron workspace this is usually `vault/`). The dialog shows how many markdown files it found.

**"skipped (already exist)"** - A note with the same target path is already in the destination; it was left untouched. Import into a new folder to compare.

**Plugin doesn't appear** - Restart Obsidian and ensure the plugin is enabled in Community Plugins.

### Getting Help

- 📝 [Create an issue](https://github.com/luisabellan/dendron-obsidian-importer/issues)
- 💬 [Discussions](https://github.com/luisabellan/dendron-obsidian-importer/discussions)

## License

MIT License - see [LICENSE](LICENSE) file for details

## Acknowledgments

- Thanks to the [Dendron](https://dendron.so) team for creating an amazing PKM system
- Thanks to the [Obsidian](https://obsidian.md) community for plugin development resources
- Inspired by the need to migrate between excellent note-taking systems

---

**Made with ❤️ for the PKM community**