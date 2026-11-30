# Dendron Importer

A plugin that helps you import your notes from Dendron vault with automatic folder structure conversion from dot-notation hierarchy to traditional folder organization.

> **🔄 Looking for the reverse?** Check out our [**Obsidian Dendron Importer VS Code Extension**](https://github.com/luisabellan/obsidian-dendron-importer) that imports Obsidian vaults into Dendron with automatic folder-to-dot-notation conversion!

## Features

- 📂 **Reads your vault** - pick your Dendron folder and every `.md` note is imported
- 🗂️ **Dot-notation to folders** - `a.b.c.md` is written under `a/b/`
- 🔗 **Links keep working** - full names are kept by default; or use short names and links are rewritten to path form
- 🛡️ **Never overwrites** - notes that already exist in the destination are skipped and counted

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
4. Click **Import**. A final notice reports how many notes were imported, skipped and ignored.

The picker uses your system's folder dialog and reads the files in the browser, so it works on desktop and mobile and never writes outside your Obsidian vault.

### Conversion rules

- Each dot in a note name becomes a folder level; the last part is the note.
- Only `.md` notes are imported. `root.md`, `*.schema.yml`, images and hidden folders (such as `.git`) are ignored.
- Note contents and frontmatter are copied as they are. With **Preserve Original Filenames** off, wikilinks are rewritten as described below.
- Folder names are the dot segments as written; characters Obsidian does not allow in names (`\ / : * ? " < > |`) become `-`.
- A note that already exists at the target path is never overwritten.

### Preserve Original Filenames

| Setting | `snippets.sql-server.foo.md` is written to | Links |
|---------|--------------------------------------------|-------|
| On (default) | `snippets/sql-server/snippets.sql-server.foo.md` | `[[snippets.sql-server.foo]]` still resolves, no rewriting |
| Off | `snippets/sql-server/foo.md` | `[[snippets.sql-server.foo]]` becomes `[[snippets/sql-server/foo]]` |

Link forms handled when rewriting: `[[a.b.c]]`, `[[alias|a.b.c]]`, `[[a.b.c#anchor]]`, embeds (`![[a.b.c]]`) and `[[dendron://vault/a.b.c]]`.

## Settings

Access plugin settings via **Settings > Dendron Importer**:

- **Default Import Folder** - Base folder for imports
- **Preserve Original Filenames** - Keep full Dendron names (on) or use only the last part and rewrite links (off)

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

# Run the unit tests
pnpm test
```

### Building

```bash
# Build for production
pnpm build
```

### Project Structure

```
dendron-obsidian-importer/
├── main.ts              # Plugin UI and import flow
├── convert.ts           # Pure name and link conversion
├── convert.test.ts      # Unit tests (vitest)
├── manifest.json        # Plugin metadata
├── styles.css          # Plugin styles
├── package.json        # Dependencies
├── tsconfig.json       # TypeScript config
├── esbuild.config.mjs  # Build configuration
└── versions.json       # Version history
```

## Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

### Roadmap

- [ ] **Asset Import** - Handle images and attachments
- [ ] **Tag Preservation** - Convert Dendron tags to Obsidian tags
- [ ] **Custom Mapping Rules** - User-defined folder mapping patterns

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