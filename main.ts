import {
    App,
    Modal,
    Notice,
    Plugin,
    PluginSettingTab,
    Setting,
    SettingDefinitionItem,
    normalizePath
} from 'obsidian';
import { parseMappingRules } from './convert';
import { ImportFile, runImport } from './importer';

interface DendronImporterSettings {
    defaultImportFolder: string;
    preserveOriginalNames: boolean;
    importAssets: boolean;
    convertTags: boolean;
    mappingRules: string;
}

const DEFAULT_SETTINGS: DendronImporterSettings = {
    defaultImportFolder: 'Imported from Dendron',
    preserveOriginalNames: true,
    importAssets: true,
    convertTags: true,
    mappingRules: ''
}

const MAPPING_DESC =
    'One rule per line: "daily.journal => Journal/Daily". Notes whose Dendron name starts with the left side are placed under the folder on the right. First matching rule wins.';

class DendronImportModal extends Modal {
    plugin: DendronImporterPlugin;
    files: File[] = [];
    importFolder: string = '';

    constructor(app: App, plugin: DendronImporterPlugin) {
        super(app);
        this.plugin = plugin;
        this.importFolder = plugin.settings.defaultImportFolder;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.createEl('h2', { text: 'Import from Dendron Vault' });

        // Dendron vault folder picker
        const pickerSetting = new Setting(contentEl)
            .setName('Dendron vault folder')
            .setDesc('Pick the folder that contains your Dendron .md notes');
        const pickedLabel = pickerSetting.descEl.createDiv({ text: 'No folder selected' });
        const input = pickerSetting.controlEl.createEl('input', { type: 'file' });
        input.setAttribute('webkitdirectory', '');
        input.setAttribute('multiple', '');
        input.addEventListener('change', () => {
            this.files = Array.from(input.files ?? []);
            const notes = this.files.filter(f => f.name.toLowerCase().endsWith('.md')).length;
            pickedLabel.setText(`${this.files.length} files found (${notes} markdown)`);
        });

        // Import destination folder
        new Setting(contentEl)
            .setName('Import Destination')
            .setDesc('Folder where imported files will be organized')
            .addText(text => {
                text.setPlaceholder('Imported Dendron Notes')
                    .setValue(this.importFolder)
                    .onChange(async (value) => {
                        this.importFolder = value;
                    });
            });

        // Options
        new Setting(contentEl)
            .setName('Preserve Original Filenames')
            .setDesc('On: keep full Dendron names (a.b.c.md in folder a/b) so links keep working. Off: use the last part (c.md) and rewrite links to a/b/c')
            .addToggle(toggle => {
                toggle.setValue(this.plugin.settings.preserveOriginalNames)
                    .onChange(async (value) => {
                        this.plugin.settings.preserveOriginalNames = value;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(contentEl)
            .setName('Import assets')
            .setDesc('Copy files from the vault\'s assets folder and fix links to them')
            .addToggle(toggle => {
                toggle.setValue(this.plugin.settings.importAssets)
                    .onChange(async (value) => {
                        this.plugin.settings.importAssets = value;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(contentEl)
            .setName('Convert tags')
            .setDesc('Turn Dendron hierarchy tags (#a.b) into Obsidian nested tags (#a/b)')
            .addToggle(toggle => {
                toggle.setValue(this.plugin.settings.convertTags)
                    .onChange(async (value) => {
                        this.plugin.settings.convertTags = value;
                        await this.plugin.saveSettings();
                    });
            });

        // Action buttons
        const buttonContainer = contentEl.createDiv({ cls: 'modal-button-container' });
        
        buttonContainer.createEl('button', { text: 'Cancel' })
            .addEventListener('click', () => this.close());

        const importBtn = buttonContainer.createEl('button', { text: 'Import', cls: 'mod-cta' });
        importBtn.addEventListener('click', () => {
            if (this.files.length === 0) {
                new Notice('Please pick your Dendron vault folder');
                return;
            }

            this.close();
            void this.plugin.importFromDendron(this.files, this.importFolder);
        });
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

export default class DendronImporterPlugin extends Plugin {
    settings: DendronImporterSettings;

    async onload() {
        await this.loadSettings();

        // Add ribbon icon
        this.addRibbonIcon('download', 'Import from Dendron', () => {
            this.showImportModal();
        });

        // Add command
        this.addCommand({
            id: 'import-dendron-vault',
            name: 'Import from Dendron Vault',
            callback: () => this.showImportModal()
        });

        // Add settings tab
        this.addSettingTab(new DendronImporterSettingTab(this.app, this));
    }

    showImportModal() {
        new DendronImportModal(this.app, this).open();
    }

    async importFromDendron(files: File[], importFolder: string) {
        try {
            new Notice('Starting Dendron import...');
            const root = normalizePath(importFolder.trim() || DEFAULT_SETTINGS.defaultImportFolder);
            const importFiles: ImportFile[] = files.map(file => ({
                name: file.name,
                relPath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
                text: () => file.text(),
                arrayBuffer: () => file.arrayBuffer(),
            }));
            const vault = this.app.vault;
            const result = await runImport(importFiles, root, this.settings, {
                exists: path => vault.getAbstractFileByPath(path) !== null,
                createFolder: async path => { await vault.createFolder(path); },
                create: async (path, text) => { await vault.create(path, text); },
                createBinary: async (path, data) => { await vault.createBinary(path, data); },
            });

            if (result.ruleErrors.length > 0) {
                new Notice(`Ignored ${result.ruleErrors.length} invalid mapping rule(s): ${result.ruleErrors[0]}`);
            }
            const renamed = result.renamed > 0 ? `, ${result.renamed} kept their full name to avoid clashes` : '';
            new Notice(`Imported ${result.imported} notes and ${result.assets} assets, skipped ${result.skipped} (already exist or failed), ignored ${result.ignored} other files${renamed}`);
        } catch (error) {
            console.error('Import failed:', error);
            new Notice('Import failed: ' + (error instanceof Error ? error.message : String(error)));
        }
    }

    async loadSettings() {
        const data = (await this.loadData()) as Partial<DendronImporterSettings> | null;
        this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }
}

class DendronImporterSettingTab extends PluginSettingTab {
    plugin: DendronImporterPlugin;

    constructor(app: App, plugin: DendronImporterPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    // Declarative settings (Obsidian 1.13+): makes the settings searchable.
    // Older versions ignore this and render display() below.
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                name: 'Default Import Folder',
                desc: 'Default folder name for importing Dendron notes',
                control: {
                    type: 'text',
                    key: 'defaultImportFolder',
                    placeholder: 'Imported from Dendron',
                    defaultValue: DEFAULT_SETTINGS.defaultImportFolder
                }
            },
            {
                name: 'Preserve Original Filenames',
                desc: 'On: keep full Dendron names (a.b.c.md in folder a/b) so links keep working. Off: use the last part (c.md) and rewrite links to a/b/c',
                control: {
                    type: 'toggle',
                    key: 'preserveOriginalNames',
                    defaultValue: DEFAULT_SETTINGS.preserveOriginalNames
                }
            },
            {
                name: 'Import assets',
                desc: 'Copy files from the vault\'s assets folder and fix links to them',
                control: {
                    type: 'toggle',
                    key: 'importAssets',
                    defaultValue: DEFAULT_SETTINGS.importAssets
                }
            },
            {
                name: 'Convert tags',
                desc: 'Turn Dendron hierarchy tags (#a.b) into Obsidian nested tags (#a/b)',
                control: {
                    type: 'toggle',
                    key: 'convertTags',
                    defaultValue: DEFAULT_SETTINGS.convertTags
                }
            },
            {
                name: 'Custom mapping rules',
                desc: MAPPING_DESC,
                control: {
                    type: 'textarea',
                    key: 'mappingRules',
                    placeholder: 'daily.journal => Journal',
                    defaultValue: DEFAULT_SETTINGS.mappingRules,
                    validate: (value: string) => {
                        const { errors } = parseMappingRules(value);
                        return errors.length > 0 ? errors.join('; ') : undefined;
                    }
                }
            }
        ];
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();

        new Setting(containerEl)
            .setName('Default Import Folder')
            .setDesc('Default folder name for importing Dendron notes')
            .addText(text => text
                .setPlaceholder('Imported from Dendron')
                .setValue(this.plugin.settings.defaultImportFolder)
                .onChange(async (value) => {
                    this.plugin.settings.defaultImportFolder = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Preserve Original Filenames')
            .setDesc('On: keep full Dendron names (a.b.c.md in folder a/b) so links keep working. Off: use the last part (c.md) and rewrite links to a/b/c')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.preserveOriginalNames)
                .onChange(async (value) => {
                    this.plugin.settings.preserveOriginalNames = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Import assets')
            .setDesc('Copy files from the vault\'s assets folder and fix links to them')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.importAssets)
                .onChange(async (value) => {
                    this.plugin.settings.importAssets = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Convert tags')
            .setDesc('Turn Dendron hierarchy tags (#a.b) into Obsidian nested tags (#a/b)')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.convertTags)
                .onChange(async (value) => {
                    this.plugin.settings.convertTags = value;
                    await this.plugin.saveSettings();
                }));

        const rulesSetting = new Setting(containerEl)
            .setName('Custom mapping rules')
            .setDesc(MAPPING_DESC);
        const rulesError = rulesSetting.descEl.createDiv({ cls: 'mod-warning' });
        const showErrors = (value: string) => {
            const { errors } = parseMappingRules(value);
            rulesError.setText(errors.join('; '));
        };
        rulesSetting.addTextArea(text => {
            text.setPlaceholder('daily.journal => Journal')
                .setValue(this.plugin.settings.mappingRules)
                .onChange(async (value) => {
                    this.plugin.settings.mappingRules = value;
                    showErrors(value);
                    await this.plugin.saveSettings();
                });
            showErrors(this.plugin.settings.mappingRules);
        });
    }
}