import * as vscode from 'vscode';
import { MomStore, getDisplayMeetingName } from './momStore';
import { I18n } from './i18n';
import * as cp from 'child_process';

export class MomWebviewPanel {
    public static currentPanel: MomWebviewPanel | undefined;
    private readonly _panel: vscode.WebviewPanel;
    private readonly _extensionUri: vscode.Uri;
    private _disposables: vscode.Disposable[] = [];
    private _store: MomStore;

    public static updateAllLanguages() {
        if (MomWebviewPanel.currentPanel) {
            MomWebviewPanel.currentPanel._update();
        }
    }

    private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, store: MomStore) {
        this._panel = panel;
        this._extensionUri = extensionUri;
        this._store = store;

        this._update();
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

        this._panel.webview.onDidReceiveMessage(
            message => {
                switch (message.command) {
                    case 'toggleLanguage':
                        vscode.commands.executeCommand('codeReviewMom.toggleLanguage');
                        return;
                    case 'jumpToCode':
                        vscode.commands.executeCommand('codeReviewMom.jumpToRecord', message.filePath, message.lineStart, message.lineEnd);
                        return;
                    case 'saveMetadata':
                        this._store.updateMetadata(message.projectName, message.meetingName, message.metadata);
                        message.metadata.participants.forEach((p: string) => this._store.addRecentParticipant(p));
                        return;
                    case 'addRecord':
                        this._store.addRecord(message.projectName, message.meetingName, message.record);
                        if (message.record.observer) message.record.observer.split(/[,;]/).map((s: string) => s.trim()).filter((s: string) => s).forEach((name: string) => this._store.addRecentParticipant(name));
                        if (message.record.assignee) message.record.assignee.split(/[,;]/).map((s: string) => s.trim()).filter((s: string) => s).forEach((name: string) => this._store.addRecentParticipant(name));
                        this._update();
                        vscode.commands.executeCommand('codeReviewMom.refreshTree');
                        return;
                    case 'updateRecord':
                        this._store.updateRecord(message.projectName, message.meetingName, message.recordId, message.updates);
                        if (!message.skipUpdate) {
                            this._update();
                        }
                        vscode.commands.executeCommand('codeReviewMom.refreshTree');
                        return;
                    case 'deleteRecord':
                        vscode.window.showWarningMessage('Are you sure you want to delete this observation?', { modal: true }, 'Delete').then(selection => {
                            if (selection === 'Delete') {
                                this._store.deleteRecord(message.projectName, message.meetingName, message.recordId);
                                this._update();
                                vscode.commands.executeCommand('codeReviewMom.refreshTree');
                            }
                        });
                        return;
                    case 'saveImage':
                        const imagePath = this._store.saveImage(message.base64);
                        if (imagePath) {
                            try {
                                const path = require('path');
                                const rootDir = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
                                if (rootDir) {
                                    const fullPath = vscode.Uri.file(path.join(rootDir, imagePath));
                                    const webviewUri = this._panel.webview.asWebviewUri(fullPath).toString();
                                    this._panel.webview.postMessage({ command: 'imageSaved', textareaId: message.textareaId, imagePath: imagePath, webviewUri: webviewUri });
                                }
                            } catch(e) {}
                        }
                        return;
                    case 'renameMeeting':
                        if (message.oldName !== message.newName) {
                            if (this._store.renameMeeting(message.projectName, message.oldName, message.newName)) {
                                this._store.setActiveMeetingName(message.newName);
                                this._update();
                                vscode.commands.executeCommand('codeReviewMom.refreshTree');
                            } else {
                                vscode.window.showErrorMessage('Failed to rename meeting. Name might already exist.');
                                this._update();
                            }
                        }
                        return;
                    case 'exportCurrentMeeting':
                        vscode.commands.executeCommand('codeReviewMom.exportMeeting');
                        return;
                    case 'dismissForm':
                        this._update();
                        return;
                    case 'showManualForm':
                        const wsFoldersManual = vscode.workspace.workspaceFolders;
                        if (wsFoldersManual && wsFoldersManual.length > 0) {
                            cp.exec('git rev-parse HEAD', { cwd: wsFoldersManual[0].uri.fsPath }, (err, stdout) => {
                                const head = err ? '' : stdout.trim();
                                this.showNewRecordForm({ isManual: true, commitId: head });
                            });
                        } else {
                            this.showNewRecordForm({ isManual: true });
                        }
                        return;
                    case 'editRecord':
                        const data = this._store.getMomData(message.projectName, message.meetingName);
                        const recordToEdit = data?.records.find(r => r.id === message.recordId);
                        if (recordToEdit) {
                            this.showNewRecordForm(recordToEdit);
                        }
                        return;
                    case 'verifyCommit':
                        const workspaceFolders = vscode.workspace.workspaceFolders;
                        if (!workspaceFolders || workspaceFolders.length === 0) {
                            this._panel.webview.postMessage({ command: 'commitVerificationResult', recordId: message.recordId, isValid: false });
                            return;
                        }
                        const cwd = workspaceFolders[0].uri.fsPath;
                        cp.exec(`git rev-parse --quiet --verify ${message.commitId}`, { cwd }, (error) => {
                            this._panel.webview.postMessage({ command: 'commitVerificationResult', recordId: message.recordId, isValid: !error });
                        });
                        return;
                    case 'getHeadCommitId':
                        const wsFolders = vscode.workspace.workspaceFolders;
                        if (!wsFolders || wsFolders.length === 0) return;
                        cp.exec('git rev-parse HEAD', { cwd: wsFolders[0].uri.fsPath }, (error, stdout) => {
                            if (!error && stdout) {
                                this._panel.webview.postMessage({ command: 'setHeadCommitId', recordId: message.recordId, commitId: stdout.trim() });
                            }
                        });
                        return;
                    case 'createMeetingFromGui':
                        vscode.commands.executeCommand('codeReviewMom.addMeeting', { projectName: message.projectName });
                        return;
                    case 'deleteMeetingFromWebview':
                        vscode.commands.executeCommand('codeReviewMom.deleteMeeting', { projectName: message.projectName, meetingName: message.meetingName });
                        return;
                }
            },
            null,
            this._disposables
        );
    }

    public static createOrShow(extensionUri: vscode.Uri, store: MomStore, preSelectProject?: string, preSelectMeeting?: string) {
        const column = vscode.window.activeTextEditor ? vscode.window.activeTextEditor.viewColumn : undefined;

        if (preSelectProject) {
            store.setActiveProjectName(preSelectProject);
        }
        if (preSelectMeeting !== undefined) {
            store.setActiveMeetingName(preSelectMeeting);
        }

        if (MomWebviewPanel.currentPanel) {
            MomWebviewPanel.currentPanel._panel.reveal(column);
            MomWebviewPanel.currentPanel._update();
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'codeReviewMom',
            'Code Review MOM',
            column || vscode.ViewColumn.One,
            { enableScripts: true, retainContextWhenHidden: true }
        );

        MomWebviewPanel.currentPanel = new MomWebviewPanel(panel, extensionUri, store);
    }

    public showNewRecordForm(data: any) {
        if (!this._panel.visible) {
            this._panel.reveal();
        }
        this._update(data);
    }

    public dispose() {
        MomWebviewPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) x.dispose();
        }
    }

    public static escapeHtml(unsafe: string): string {
        return (unsafe || '').replace(/[&<"']/g, function(m) {
            switch (m) {
                case '&': return '&amp;';
                case '<': return '&lt;';
                case '>': return '&gt;';
                case '"': return '&quot;';
                case "'": return '&#039;';
                default: return m;
            }
        });
    }

    public _update(newRecordData?: any) {
        const webview = this._panel.webview;
        this._panel.webview.html = this._getHtmlForWebview(webview, newRecordData);
    }

    private _getHtmlForWebview(webview: vscode.Webview, newRecordData?: any) {
        const activeProject = this._store.getActiveProjectName();
        const activeMeeting = this._store.getActiveMeetingName();
        const recentParticipants = this._store.getRecentParticipants();

        let extensionVersion = '0.1.0';
        try {
            const fs = require('fs');
            const path = require('path');
            const versionPath = path.join(this._extensionUri.fsPath, 'version.txt');
            extensionVersion = fs.readFileSync(versionPath, 'utf8').trim();
        } catch (e) {
            console.error("Failed to read version.txt", e);
        }

        const showForm = newRecordData !== undefined;

        let mainContent = '';
        if (!activeProject) {
            mainContent = `
                <div class="empty-state">
                    <h2>Welcome to Code Review MOM</h2>
                    <p>Select or create a new Project from the VS Code Sidebar to get started.</p>
                </div>
            `;
        } else if (!activeMeeting) {
            mainContent = `
                <div class="empty-state">
                    <h2>Project: ${activeProject}</h2>
                    <p>No meeting found. Please create one.</p>
                    <button onclick="createMeetingFromGui()">Create Meeting</button>
                </div>
            `;
        } else {
            const data = this._store.getMomData(activeProject, activeMeeting);
            if (data) {
                const meta = data.metadata;
                const records = data.records;
                
                let timeStart = "12:00";
                let timeEnd = "13:00";
                if (meta.time && meta.time.includes(' - ')) {
                    [timeStart, timeEnd] = meta.time.split(' - ').map(s => s.trim());
                }

                const timeOptions: string[] = [];
                for (let h = 0; h < 24; h++) {
                    for (let m = 0; m < 60; m += 15) {
                        const hh = h.toString().padStart(2, '0');
                        const mm = m.toString().padStart(2, '0');
                        timeOptions.push(`${hh}:${mm}`);
                    }
                }
                const generateTimeSelect = (id: string, selectedValue: string) => {
                    return `<select id="${id}">
                        ${timeOptions.map(t => `<option value="${t}" ${t === selectedValue ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>`;
                };

                const renderImagePreviewHtml = (imagePath: string | undefined, prefix: string, id: string, isReadOnly: boolean = false) => {
                    if (!imagePath) return '';
                    try {
                        const rootDir = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
                        if (rootDir) {
                            const path = require('path');
                            const fullPath = vscode.Uri.file(path.join(rootDir, imagePath));
                            const webviewUri = webview.asWebviewUri(fullPath).toString();
                            return `
                                <div style="position:relative; display:inline-block; margin-top:10px;">
                                    <img src="${webviewUri}" style="max-height:150px; border:1px solid var(--vscode-widget-border); border-radius:4px;" />
                                    ${isReadOnly ? '' : `<button onclick="removeImage('image-path-${prefix}-${id}', 'preview-${prefix}-${id}')" style="position:absolute; top:-5px; right:-5px; width:20px; height:20px; padding:0; background:var(--vscode-errorForeground); color:white; border-radius:50%; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:12px; line-height:1;">✕</button>`}
                                </div>
                            `;
                        }
                    } catch(e) {}
                    return '';
                };

                const renderCodeBlockHtml = (code: string | undefined, startLine: number | undefined) => {
                    if (!code || !code.trim()) return '<pre style="display:none;"><code></code></pre>';
                    let cleanCode = code.replace(/^(?:[ \t]*[\r\n])+/, '').trimEnd();
                    const lines = cleanCode.split('\n');
                    const start = startLine !== undefined ? startLine + 1 : 1;
                    const lineNums = lines.map((_, i) => `${start + i}`).join('\n');
                    const codeEscaped = MomWebviewPanel.escapeHtml(cleanCode);
                    return `
                        <div style="display:flex; background:var(--vscode-editor-background); border:1px solid var(--vscode-widget-border); border-radius:2px; font-family:var(--vscode-editor-font-family); font-size:1em; overflow:hidden;">
                            <pre style="margin:0; padding:4px 8px; border-right:1px solid var(--vscode-widget-border); color:var(--vscode-editorLineNumber-foreground); background:var(--vscode-editorGutter-background); text-align:right; user-select:none; border-top:none; border-bottom:none; border-left:none;"><code style="padding:0 !important; margin:0 !important; display:block; font-family:var(--vscode-editor-font-family); line-height:1.5; background:transparent;">${lineNums}</code></pre>
                            <pre style="margin:0; padding:4px 8px; flex:1; overflow-x:auto; background:transparent; border:none;"><code style="padding:0 !important; margin:0 !important; display:block; font-family:var(--vscode-editor-font-family); line-height:1.5; background:transparent;">${codeEscaped}</code></pre>
                        </div>
                    `;
                };

                let recordsHtml = records.length === 0 ? '<tr><td colspan="7">No observation</td></tr>' : 
                    records.map((r, i) => {
                        const capitalizeName = (name: string) => name.split(' ').map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
                        const capitalizeCsv = (csv: string | undefined) => (csv || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s).map(capitalizeName).join(', ');
                        r.observer = capitalizeCsv(r.observer);
                        r.assignee = capitalizeCsv(r.assignee);

                        const renderRecordChipsHtml = (namesString: string | undefined, hiddenId: string, containerId: string, isReadOnly: boolean = false) => {
                            const arr = (namesString || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s);
                            return arr.map((name, idx) => `
                                <div class="chip" ${isReadOnly ? 'style="padding-right: 6px;"' : ''}>${name} ${isReadOnly ? '' : `<span onclick="window.removeRecordChip(event, '${containerId}', '${hiddenId}', ${idx})">✕</span>`}</div>
                            `).join('');
                        };

                        const inlineMetaGrid = `
                            <div style="display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:5px; border-bottom:1px dashed var(--vscode-widget-border);">
                                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap:5px; width:100%;">
                                <div>
                                    <label style="font-size:0.8em; margin-bottom:2px;">Observer</label>
                                    <div class="chips-container" id="chips-obs-${r.id}" ${r.isResolved ? '' : `onclick="document.getElementById('chip-input-obs-${r.id}').focus()"`} style="${r.isResolved ? 'background:transparent; border-color:transparent; padding-left:0;' : ''}">
                                        ${renderRecordChipsHtml(r.observer, `edit-obs-${r.id}`, `chips-obs-${r.id}`, r.isResolved)}
                                        ${r.isResolved ? '' : `<input type="text" id="chip-input-obs-${r.id}" class="autocomplete-input record-chip-input" placeholder="Type name..." data-hidden="edit-obs-${r.id}" data-container="chips-obs-${r.id}" autocomplete="off">`}
                                    </div>
                                    <input type="hidden" id="edit-obs-${r.id}" value="${r.observer || ''}">
                                </div>
                                <div>
                                    <label style="font-size:0.8em; margin-bottom:2px;">Assignee</label>
                                    <div class="chips-container" id="chips-ass-${r.id}" ${r.isResolved ? '' : `onclick="document.getElementById('chip-input-ass-${r.id}').focus()"`} style="${r.isResolved ? 'background:transparent; border-color:transparent; padding-left:0;' : ''}">
                                        ${renderRecordChipsHtml(r.assignee, `edit-ass-${r.id}`, `chips-ass-${r.id}`, r.isResolved)}
                                        ${r.isResolved ? '' : `<input type="text" id="chip-input-ass-${r.id}" class="autocomplete-input record-chip-input" placeholder="Type name..." data-hidden="edit-ass-${r.id}" data-container="chips-ass-${r.id}" autocomplete="off">`}
                                    </div>
                                    <input type="hidden" id="edit-ass-${r.id}" value="${r.assignee || ''}">
                                </div>
                                <div><label style="font-size:0.8em; margin-bottom:2px;">File</label><input type="text" id="edit-file-${r.id}" value="${r.filePath || ''}" style="width:100%; padding:4px 6px; font-size:1em;" ${r.isResolved ? 'readonly' : ''} onblur="saveRowEdits('${r.id}', true)" onkeydown="if(event.key==='Enter'){this.blur();}"></div>
                                <div><label style="font-size:0.8em; margin-bottom:2px;">Line</label><input type="number" id="edit-line-${r.id}" value="${r.lineStart !== undefined ? r.lineStart + 1 : ''}" style="width:100%; padding:4px 6px; font-size:1em;" ${r.isResolved ? 'readonly' : ''} onblur="saveRowEdits('${r.id}', true)" onkeydown="if(event.key==='Enter'){this.blur();}"></div>
                                </div>
                                <div style="padding-left:10px;">
                                    <button onclick="deleteRecord('${r.id}')" style="background:transparent; color:var(--vscode-errorForeground); border:none; font-size:1.2em; cursor:pointer; padding:2px;" title="Delete this observation">🗑️</button>
                                </div>
                            </div>
                        `;

                        const getLinesText = (lineStart: number | undefined, codeSnippet: string | undefined) => {
                            if (lineStart === undefined) return '';
                            const start = lineStart + 1;
                            let cleanCode = codeSnippet && codeSnippet.trim() ? codeSnippet.replace(/^(?:[ \t]*[\r\n])+/, '').trimEnd() : '';
                            const count = cleanCode ? cleanCode.split('\n').length : 1;
                            const end = start + count - 1;
                            return start === end ? `(Line ${start})` : `(Lines ${start}-${end})`;
                        };
                        const linesText = getLinesText(r.lineStart, r.codeSnippet);

                        const originalCodeBlock = (r.codeSnippet && r.codeSnippet.trim()) ? `
                            <div class="code-block-container" style="width:100%; margin-bottom:0px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                                    <div style="display:flex; align-items:center; gap:10px;">
                                        <h4 style="margin:0; font-size:0.9em;">Original Code ${linesText}</h4>
                                        ${r.filePath ? `<button style="margin-bottom:0; padding:0; background:transparent; color:var(--vscode-textLink-foreground); text-decoration:underline; font-size:0.85em; height:auto; line-height:1;" onclick="jumpToCode('${r.filePath.replace(/\\\\/g, '\\\\\\\\')}', ${r.lineStart}, ${r.lineEnd})">↗️ Jump to File</button>` : ''}
                                    </div>
                                    ${r.isResolved ? '' : `<button onclick="toggleCodeEdit('${r.id}')" style="background:transparent; color:var(--vscode-textLink-foreground); padding:0; text-decoration:underline; font-size:0.85em; height:auto; line-height:1;">✏️ Edit</button>`}
                                </div>
                                <div id="pre-code-${r.id}" style="margin:0;">
                                    ${renderCodeBlockHtml(r.codeSnippet, r.lineStart)}
                                </div>
                                <textarea id="edit-code-${r.id}" rows="4" style="display:none; width:100%; box-sizing:border-box; background:var(--vscode-input-background); color:var(--vscode-input-foreground); font-family:var(--vscode-editor-font-family); resize:vertical; padding:6px; font-size:1em;" onblur="saveRowEdits('${r.id}', true)">${r.codeSnippet}</textarea>
                            </div>
                        ` : `
                            <div class="code-block-container" style="width:100%; margin-bottom:0px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                                    <div style="display:flex; align-items:center; gap:10px;">
                                        ${r.isResolved ? '' : `<button id="btn-add-code-${r.id}" onclick="toggleCodeEdit('${r.id}'); document.getElementById('btn-add-code-${r.id}').style.display='none';" style="background:transparent; color:var(--vscode-textLink-foreground); padding:0; text-decoration:underline; font-size:0.85em; height:auto; line-height:1;">+ Add Code Snippet</button>`}
                                        ${r.filePath ? `<button style="margin-bottom:0; padding:0; background:transparent; color:var(--vscode-textLink-foreground); text-decoration:underline; font-size:0.85em; height:auto; line-height:1;" onclick="jumpToCode('${r.filePath.replace(/\\\\/g, '\\\\\\\\')}', ${r.lineStart}, ${r.lineEnd})">↗️ Jump to File</button>` : ''}
                                    </div>
                                </div>
                                <div id="pre-code-${r.id}" style="display:none; margin:0;">
                                    ${renderCodeBlockHtml('', undefined)}
                                </div>
                                <textarea id="edit-code-${r.id}" rows="4" style="display:none; width:100%; box-sizing:border-box; background:var(--vscode-input-background); color:var(--vscode-input-foreground); font-family:var(--vscode-editor-font-family); resize:vertical; padding:6px; font-size:1em;" onblur="saveRowEdits('${r.id}', true)"></textarea>
                            </div>
                        `;

                        const commentBlock = `
                            <div class="full-comment" style="width:100%;">
                                <h4 style="margin: 0 0 2px 0; font-size:0.9em;">Observation</h4>
                                <textarea id="edit-comment-${r.id}" rows="${Math.max(2, (r.comment || '').split('\\n').length)}" oninput="this.style.height = ''; this.style.height = this.scrollHeight + 'px'" style="width:100%; box-sizing:border-box; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border); padding:6px; border-radius:2px; font-family:var(--vscode-font-family); resize:vertical; font-size:1em; overflow:hidden;" ${r.isResolved ? 'readonly' : ''} onblur="saveRowEdits('${r.id}', true)">${MomWebviewPanel.escapeHtml(r.comment)}</textarea>
                                <div id="preview-obs-${r.id}">${renderImagePreviewHtml(r.observationImagePath, 'obs', r.id, r.isResolved)}</div>
                                <input type="hidden" id="image-path-obs-${r.id}" value="${r.observationImagePath || ''}">
                            </div>
                        `;

                        let resolveFormBlock = '';
                        if (r.isResolved) {
                            let resolvedIn = '';
                            if (r.resolvedCommitId) resolvedIn += 'Commit ' + r.resolvedCommitId;
                            if (r.resolvedCommitId && r.resolutionVersion) resolvedIn += ' / ';
                            if (r.resolutionVersion) resolvedIn += 'Version ' + r.resolutionVersion;
                            resolveFormBlock = `
                                <div class="resolve-form" style="width:100%; padding-top:5px; border-top:1px dashed var(--vscode-widget-border);">
                                    <div style="display: flex; justify-content: flex-start; align-items: center; gap: 10px;">
                                        <span style="font-size:0.9em; background-color:#4caf50; color:black; padding:2px 8px; border-radius:12px; font-weight:bold; margin-right:5px;">OK</span>
                                        <span style="font-size:0.9em;"><strong>Resolved in:</strong> ${resolvedIn} ${r.resolvedDate ? `<span style="color:var(--vscode-descriptionForeground); margin-left:8px; font-size:0.9em;">(${r.resolvedDate})</span>` : ''}</span>
                                        <button onclick="unresolveRecord('${r.id}')" class="secondary" style="height:auto; padding:2px 6px; font-size:0.85em; margin:0;">↩️ Reopen</button>
                                    </div>
                                    ${r.codeSnippetAfter && r.codeSnippetAfter.trim() !== '' ? `
                                    <div class="code-block-container" style="margin-top:5px;">
                                        <h4 style="margin:0 0 2px 0; font-size:0.9em;">After (${resolvedIn})</h4>
                                        ${renderCodeBlockHtml(r.codeSnippetAfter, undefined)}
                                    </div>` : ''}
                                    ${r.resolutionComment ? `<div style="margin-top:5px; padding:4px; background:var(--vscode-input-background); border-radius:4px; font-size:0.9em;"><strong>Note:</strong> ${r.resolutionComment}</div>` : ''}
                                </div>
                            `;
                        } else {
                            resolveFormBlock = `
                                <div class="resolve-form" style="width:100%; padding-top:5px; border-top:1px dashed var(--vscode-widget-border);">
                                    <div style="display:flex; justify-content:flex-start; align-items:center; gap:10px; margin-bottom:5px;">
                                        <h4 style="margin:0; font-size:1em;">Mark as Resolved</h4>
                                        <button id="res-btn-${r.id}" class="resolve-btn" onclick="resolveRecord('${r.id}')" ${(r.resolvedCommitId || r.resolutionVersion) ? '' : 'disabled title="need commit ID or Version"'} style="margin:0; padding:2px 8px; font-size:0.9em; height:auto;">Resolve</button>
                                    </div>
                                    <div class="form-row" style="margin-bottom:4px;">
                                        <div style="display:flex; justify-content:space-between; align-items:center;">
                                            <label style="font-size:0.8em; margin-bottom:0;">Commit ID (Optional if Version is provided):</label>
                                            <button type="button" class="secondary" style="height:auto; padding:2px 6px; font-size:0.8em; margin:0;" onclick="useHeadCommit('${r.id}')" title="Insert current HEAD commit ID">⏬ Fill HEAD</button>
                                        </div>
                                        <input type="text" id="res-commit-${r.id}" placeholder="e.g. abc1234" oninput="onCommitInput('${r.id}')" value="${r.resolvedCommitId || ''}" style="width:100%; box-sizing:border-box; padding:6px; font-size:1em;">
                                    </div>
                                    <div class="form-row" style="margin-bottom:4px;">
                                        <label style="font-size:0.8em; margin-bottom:0;">Version Resolved (Optional if Commit ID is provided):</label>
                                        <input type="text" id="res-version-${r.id}" placeholder="e.g. v2.0.1" oninput="onCommitInput('${r.id}')" value="${r.resolutionVersion || ''}" style="width:100%; box-sizing:border-box; padding:6px; font-size:1em;">
                                    </div>
                                    <div class="form-row" style="margin-bottom:4px;">
                                        <label style="font-size:0.8em; margin-bottom:0;">Note (Optional):</label>
                                        <button type="button" onclick="toggleAfterCode('${r.id}')" style="background:transparent; color:var(--vscode-textLink-foreground); padding:0; text-decoration:underline; font-size:0.8em; height:auto; text-align:left;">+ Add After Snippet</button>
                                        <div id="res-code-container-${r.id}" style="display:${r.codeSnippetAfter ? 'block' : 'none'}; margin-top:2px;">
                                            <textarea id="res-code-${r.id}" rows="4" style="width:100%; box-sizing:border-box; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border); padding:6px; font-family:var(--vscode-editor-font-family); resize:vertical; font-size:1em;" placeholder="Paste code snippet after resolution here...">${MomWebviewPanel.escapeHtml(r.codeSnippetAfter || '')}</textarea>
                                        </div>
                                    </div>
                                    <textarea id="res-comment-${r.id}" rows="2" style="width:100%; box-sizing:border-box; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border); padding:6px; font-family:var(--vscode-font-family); resize:vertical; font-size:1em;" placeholder="Resolution comment...">${MomWebviewPanel.escapeHtml(r.resolutionComment || '')}</textarea>
                                    <div id="preview-res-${r.id}">${renderImagePreviewHtml(r.resolutionImagePath, 'res', r.id, r.isResolved)}</div>
                                    <input type="hidden" id="image-path-res-${r.id}" value="${r.resolutionImagePath || ''}">
                                </div>
                            `;
                        }

                        const actionsBlock = r.isResolved ? '' : `
                            <div style="display:flex; justify-content:flex-end; align-items:center; width:100%; padding-top:8px; border-top:1px dashed var(--vscode-widget-border);">
                            </div>
                        `;

                        return `
                        <tr class="record-row ${r.isResolved ? 'resolved-row' : ''}">
                            <td onclick="toggleRow(${i})">#${i + 1}</td>
                            <td id="sum-status-${r.id}" onclick="toggleRow(${i})">${r.isResolved ? '✅' : '⏳'}</td>
                            <td id="sum-obs-${r.id}" onclick="toggleRow(${i})">${r.observer || '-'}</td>
                            <td id="sum-comment-${r.id}" onclick="toggleRow(${i})">${r.comment}</td>
                            <td id="sum-ass-${r.id}" onclick="toggleRow(${i})">${r.assignee || '-'}</td>
                        </tr>
                        <tr id="details-${i}" class="details-row" style="display: none;">
                            <td colspan="5">
                                <div class="details-content">
                                    ${inlineMetaGrid}
                                    ${originalCodeBlock}
                                    ${commentBlock}
                                    ${resolveFormBlock}
                                    ${actionsBlock}
                                </div>
                            </td>
                        </tr>
                        `;
                    }).join('');

                const formHtml = showForm ? `
                    <div class="new-record-form">
                        <h3>${newRecordData ? 'Add Code Review Observation' : 'Add Manual Observation'}</h3>
                        
                        <div class="form-row">
                            <label>Observer:</label>
                            <div class="chips-container" id="new-obs-container" onclick="document.getElementById('recordObserverInput').focus()">
                                <input type="text" id="recordObserverInput" placeholder="Who raised this (Type names...)" class="autocomplete-input record-chip-input" autocomplete="off" data-container="new-obs-container" data-hidden="recordObserver" oninput="validateForm()">
                            </div>
                            <input type="hidden" id="recordObserver" value="${newRecordData?.observer || ''}">
                        </div>
                        
                        <div class="form-row">
                            <label>Assignee:</label>
                            <div class="chips-container" id="new-ass-container" onclick="document.getElementById('recordAssigneeInput').focus()">
                                <input type="text" id="recordAssigneeInput" placeholder="Responsible person (Type names...)" class="autocomplete-input record-chip-input" autocomplete="off" data-container="new-ass-container" data-hidden="recordAssignee" oninput="validateForm()">
                            </div>
                            <input type="hidden" id="recordAssignee" value="${newRecordData?.assignee || ''}">
                        </div>
                        
                        <div class="form-row">
                            <label>File (Optional):</label> 
                            <input type="text" id="recordFile" value="${newRecordData?.filePath || ''}">
                        </div>
                        
                        <div class="form-row">
                            <label>Line (Optional):</label> 
                            <input type="number" id="recordLine" value="${newRecordData && newRecordData.lineStart !== undefined ? newRecordData.lineStart + 1 : ''}">
                        </div>
                        
                        <div class="form-row">
                            <label>Code Snippet (Optional):</label>
                            <textarea id="recordCode" rows="4">${newRecordData?.codeSnippet || ''}</textarea>
                        </div>
                        
                        <div class="form-row">
                            <label>Observation:</label>
                            <textarea id="commentInput" rows="3" placeholder="Enter your review comment..." oninput="validateForm()">${newRecordData?.comment || ''}</textarea>
                            <div id="preview-obs-new"></div>
                            <input type="hidden" id="image-path-obs-new" value="">
                        </div>
                        <div class="form-actions">
                            <button id="saveRecordBtn" onclick="saveRecord()">Save</button>
                            <button onclick="dismissForm()" class="secondary">Cancel</button>
                        </div>
                        <script>
                            window.newRecordData = ${JSON.stringify(newRecordData || null)};
                            window.renderRecordChips('new-obs-container', 'recordObserver');
                            window.renderRecordChips('new-ass-container', 'recordAssignee');
                            validateForm();
                        </script>
                    </div>
                ` : '';

                mainContent = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                        <div>
                            <button onclick="toggleLanguage()" class="secondary" title="Toggle Language" style="font-size: 1.2em; padding: 4px 8px;">🌐 ${I18n.language === 'en' ? 'EN' : '日本語'}</button>
                        </div>
                        <div style="display:flex; gap:10px;">
                            <button onclick="exportCurrentMeeting()" class="secondary" title="Export this meeting to a printable HTML file">${I18n.t('btn.exportHtml')}</button>
                            <button onclick="createMeetingFromGui()">+ New Meeting</button>
                        </div>
                    </div>

                    <div class="metadata-section">
                        <div class="header-actions" style="border-bottom:none; margin-bottom:0; padding-bottom:15px; display:flex; justify-content:space-between; align-items:center;">
                            <h3 style="display:flex; align-items:center; gap:10px; flex:1; margin:0; min-width:0;">
                                <span style="color:var(--vscode-descriptionForeground); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex-shrink:1; max-width:30%;" title="${activeProject}">[${activeProject}]</span>
                                <input type="text" id="meeting-title" value="${getDisplayMeetingName(activeMeeting)}" class="title-input" title="Edit meeting name" style="flex:1;">
                            </h3>
                            <button onclick="deleteCurrentMeeting()" style="flex-shrink:0; background:transparent; color:var(--vscode-errorForeground); padding:4px 8px; margin-left:15px; border:1px solid var(--vscode-errorForeground);" title="Delete this meeting">🗑️ Delete</button>
                        </div>
                        <div class="meta-grid">
                            <div>
                                <label>${I18n.t('label.date')}:</label>
                                <input type="date" id="meta-date" value="${meta.date}">
                            </div>
                            <div>
                                <label>${I18n.t('label.timeMaker')}:</label>
                                <div style="display: flex; gap: 15px; align-items: center;">
                                    <div style="display: flex; gap: 5px; align-items: center;">
                                        ${generateTimeSelect('meta-time-start', timeStart)}
                                        <span>to</span>
                                        ${generateTimeSelect('meta-time-end', timeEnd)}
                                    </div>
                                    <div style="display: flex; gap: 5px; align-items: center;">
                                        <span style="font-size: 0.9em; opacity: 0.8; white-space: nowrap;">Maker:</span>
                                        <input type="text" id="meta-maker-name" value="${meta.makerName || ''}" placeholder="E.g. TOK" onchange="autoSave()" style="width: 100px;">
                                    </div>
                                </div>
                            </div>
                            <div class="participant-input-area">
                                <label>${I18n.t('label.participants')}:</label>
                                <div class="chips-container" id="chips-container" onclick="document.getElementById('meta-participants').focus()">
                                    <input type="text" id="meta-participants" class="autocomplete-input" autocomplete="off" placeholder="Add name & press ';' or ',' or Enter">
                                </div>
                                <script>
                                    window.initialParticipants = ${JSON.stringify(meta.participants || [])};
                                </script>
                            </div>
                            <div>
                                <label>${I18n.t('label.gitRemote')}:</label>
                                <input type="text" id="meta-remote" value="${meta.remoteUrl}" readonly class="${!meta.remoteUrl ? 'warning' : ''}">
                            </div>
                            <div>
                                <label>${I18n.t('label.baseCommit')}:</label>
                                <input type="text" id="meta-base-commit" value="${meta.baseCommit || ''}" onchange="autoSave()">
                            </div>
                            <div>
                                <label>${I18n.t('label.commitReview')}:</label>
                                <input type="text" id="meta-commit" value="${meta.commitId || ''}" onchange="autoSave()">
                            </div>
                            <div>
                                <label>${I18n.t('label.baseVersion')}:</label>
                                <input type="text" id="meta-base-version" value="${meta.baseVersion || ''}" onchange="autoSave()">
                            </div>
                            <div>
                                <label>${I18n.t('label.versionReview')}:</label>
                                <input type="text" id="meta-review-version" value="${meta.reviewVersion || ''}" onchange="autoSave()">
                            </div>
                            <div style="grid-column: 1 / -1;">
                                <label>${I18n.t('label.refDoc')}:</label>
                                <textarea id="meta-reference-doc" oninput="this.style.height = ''; this.style.height = this.scrollHeight + 'px'; autoSave()" style="resize: none; min-height: 40px; overflow-y: hidden;" placeholder="E.g. PRD-1234, Architecture Spec v2.pdf...">${meta.referenceDocument || ''}</textarea>
                            </div>
                        </div>
                    </div>

                    ${formHtml}

                    <div class="records-section">
                        <div class="records-header" style="display:flex; justify-content:space-between; align-items:center;">
                            <h3>${I18n.t('label.observation')}</h3>
                            <button onclick="showManualForm()">${I18n.t('btn.addManualObs')}</button>
                        </div>
                        <table>
                            <thead>
                                <tr>
                                    <th style="width: 5%;">#</th>
                                    <th style="width: 8%;">${I18n.t('label.status')}</th>
                                    <th style="width: 22%;">${I18n.t('label.observer')}</th>
                                    <th style="width: 45%;">${I18n.t('label.observation')}</th>
                                    <th style="width: 20%;">${I18n.t('label.assignee')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${recordsHtml}
                            </tbody>
                        </table>
                    </div>
                `;
            }
        }

        return `<!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Code Review MOM</title>
                <!-- Highlight.js for syntax highlighting -->
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/styles/github-dark.min.css">
                <script src="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/highlight.min.js"></script>
                
                <style>
                    body { margin: 0; padding: 20px; font-family: var(--vscode-font-family); color: var(--vscode-editor-foreground); background-color: var(--vscode-editor-background); display: flex; flex-direction: column; gap: 20px; height: 100vh; overflow-y: auto; box-sizing: border-box; }
                    
                    /* UI Elements */
                    input, select, textarea { background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); padding: 6px; border-radius: 2px; box-sizing: border-box; }
                    input[type="text"], input[type="date"], input[type="time"], input[type="number"], textarea { width: 100%; }
                    
                    /* Webkit icon visibility fix */
                    input[type="date"]::-webkit-calendar-picker-indicator,
                    input[type="time"]::-webkit-calendar-picker-indicator {
                        cursor: pointer;
                        filter: invert(var(--vscode-editor-foreground-invert-opacity, 0.5));
                    }

                    button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 6px 12px; cursor: pointer; border-radius: 2px; }
                    button:hover { background: var(--vscode-button-hoverBackground); }
                    button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
                    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
                    button:disabled { opacity: 0.5; cursor: not-allowed; background: var(--vscode-button-secondaryBackground); color: var(--vscode-disabledForeground); }
                    
                    /* Metadata */
                    .metadata-section { background: var(--vscode-editorWidget-background); padding: 15px; border: 1px solid var(--vscode-widget-border); border-radius: 4px; }
                    .header-actions { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--vscode-widget-border); padding-bottom: 10px; margin-bottom: 15px; }
                    .header-actions h3 { margin: 0; width: 100%; display: flex; align-items: center; gap: 10px; }
                    .title-input { background: transparent; border: 1px dashed transparent; font-size: 1.1em; font-weight: bold; width: 100%; min-width: 0; flex: 1; padding: 2px 5px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
                    .title-input:hover, .title-input:focus { border-color: var(--vscode-focusBorder); background: var(--vscode-input-background); }
                    
                    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 15px; }
                    .meta-grid label { display: block; margin-bottom: 5px; font-size: 0.9em; opacity: 0.8; }
                    input.warning { border-color: var(--vscode-inputValidation-warningBorder); }

                    /* Outlook Chips */
                    .chips-container { display: flex; flex-wrap: wrap; gap: 5px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); padding: 4px; border-radius: 2px; cursor: text; min-height: 28px; align-items: center; }
                    .chip { background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); padding: 2px 6px; border-radius: 12px; font-size: 12px; display: flex; align-items: center; gap: 5px; }
                    .chip span { cursor: pointer; opacity: 0.6; }
                    .chip span:hover { opacity: 1; }
                    .chips-container input { border: none; background: transparent; flex-grow: 1; outline: none; min-width: 100px; padding: 0; }
                    
                    /* Autocomplete Suggestion Box */
                    .autocomplete-suggestion-box {
                        position: absolute;
                        background: var(--vscode-editorWidget-background);
                        border: 1px solid var(--vscode-widget-border);
                        box-shadow: 0 4px 6px rgba(0,0,0,0.3);
                        border-radius: 4px;
                        max-height: 150px;
                        overflow-y: auto;
                        z-index: 1000;
                        padding: 4px 0;
                        display: none;
                        list-style-type: none;
                        margin: 0;
                    }
                    .autocomplete-suggestion-box li {
                        padding: 4px 10px;
                        cursor: pointer;
                        font-family: var(--vscode-font-family);
                        font-size: 0.9em;
                    }
                    .autocomplete-suggestion-box li:hover, .autocomplete-suggestion-box li.selected {
                        background: var(--vscode-list-activeSelectionBackground);
                        color: var(--vscode-list-activeSelectionForeground);
                    }
                    
                    /* Forms */
                    .new-record-form { background: var(--vscode-editorWidget-background); padding: 15px; border: 1px solid var(--vscode-widget-border); border-radius: 4px; border-left: 4px solid var(--vscode-activityBar-activeBorder); }
                    .form-row { margin-bottom: 10px; }
                    .form-row label { font-weight: bold; margin-bottom: 4px; display:block; opacity: 0.8;}
                    button.resolve-btn:disabled { opacity: 0.8; background-color: var(--vscode-button-secondaryBackground, rgba(120, 120, 120, 0.4)); color: var(--vscode-button-secondaryForeground, #ddd); border: 1px solid var(--vscode-button-border, #666); cursor: not-allowed; }
                    
                    /* Table */
                    .records-section { flex-grow: 1; }
                    table { width: 100%; border-collapse: collapse; }
                    th, td { text-align: left; padding: 10px; border-bottom: 1px solid var(--vscode-panel-border); }
                    th { font-weight: 600; opacity: 0.8; }
                    .record-row { cursor: pointer; transition: background-color 0.1s; }
                    .record-row:hover { background-color: var(--vscode-list-hoverBackground); }
                    .resolved-row { opacity: 0.6; }
                    .resolved-row td { text-decoration: line-through; }
                    .resolved-row td:nth-child(2) { text-decoration: none; }
                    
                    /* Expandable Details */
                    .details-row td { padding: 0; border-bottom: none; }
                    .details-content { padding: 6px 10px; background: var(--vscode-editor-inactiveSelectionBackground); border-bottom: 1px solid var(--vscode-panel-border); display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
                    .full-comment { width: 100%; }
                    
                    /* Code Compare & Highlighting */
                    pre { margin: 0; background: var(--vscode-textCodeBlock-background); padding: 10px; overflow-x: auto; border-radius: 2px; border: 1px solid var(--vscode-widget-border); }
                    .code-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; width: 100%; }
                    .code-block-container { width: 100%; }
                    .code-block-container h4 { margin: 0 0 5px 0; opacity: 0.8; }
                    
                    .resolve-form { width: 100%; margin-top: 15px; padding-top: 15px; border-top: 1px dashed var(--vscode-widget-border); }
                    .resolve-form h4 { margin: 0 0 10px 0; color: var(--vscode-textLink-foreground); }
                </style>
            </head>
            <body>
                <div style="min-height: 100vh; display: flex; flex-direction: column;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                        <span style="font-size: 0.8em; opacity: 0.6; font-weight: bold; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); padding: 2px 6px; border-radius: 4px;">v${extensionVersion}</span>
                    </div>
                    <div style="flex: 1;">
                        ${mainContent}
                    </div>
                </div>

                <script>
                    const vscode = acquireVsCodeApi();
                    window.participantsList = ${JSON.stringify(Array.from(this._store.getRecentParticipants()))};

                    const state = vscode.getState() || { expandedRowIndex: null };

                    // Initialize syntax highlighting
                    document.addEventListener('DOMContentLoaded', (event) => {
                        document.querySelectorAll('pre code').forEach((el) => {
                            hljs.highlightElement(el);
                        });
                        
                        if (state.expandedRowIndex !== null) {
                            const details = document.getElementById('details-' + state.expandedRowIndex);
                            if (details) details.style.display = 'table-row';
                        }
                    });

                    window.showManualForm = function() {
                        const commitId = document.getElementById('meta-commit').value.trim();
                        const reviewVersion = document.getElementById('meta-review-version')?.value.trim() || '';
                        if (!commitId && !reviewVersion) {
                            alert('⚠️ Either "Commit for Review" or "Version for Review" is required. Please fill at least one before adding an observation.');
                            return;
                        }
                        vscode.postMessage({ command: 'showManualForm' });
                    };

                    function validateForm() {
                        const obs = document.getElementById('recordObserver')?.value.trim();
                        const ass = document.getElementById('recordAssignee')?.value.trim();
                        const cmt = document.getElementById('commentInput')?.value.trim();
                        const btn = document.getElementById('saveRecordBtn');
                        if (btn) {
                            btn.disabled = (!obs || !ass || !cmt);
                        }
                    }

                    let suggestionBox = null;
                    let currentSuggestions = [];
                    let activeSuggestionIndex = -1;
                    let activeInput = null;

                    function initSuggestionBox() {
                        if (!suggestionBox) {
                            suggestionBox = document.createElement('ul');
                            suggestionBox.id = 'suggestion-box';
                            suggestionBox.className = 'autocomplete-suggestion-box';
                            document.body.appendChild(suggestionBox);
                        }
                    }

                    function hideSuggestionBox() {
                        if (suggestionBox) suggestionBox.style.display = 'none';
                        activeSuggestionIndex = -1;
                        activeInput = null;
                    }

                    function capitalizeName(name) {
                        return name.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
                    }

                    function getSearchTerm(val, isChip) {
                        if (isChip) return val.trimStart();
                        const parts = val.split(/[,;]/).map(s => s.trimStart());
                        return parts[parts.length - 1];
                    }

                    function handleAutocompleteInput(e) {
                        initSuggestionBox();
                        const input = e.target;
                        const isChip = input.id === 'meta-participants' || input.classList.contains('record-chip-input');
                        const val = input.value;
                        const term = getSearchTerm(val, isChip);
                        
                        if (term.length === 0) {
                            hideSuggestionBox();
                            return;
                        }

                        const participants = window.participantsList || [];
                        currentSuggestions = participants.filter(p => p.toLowerCase().startsWith(term.toLowerCase()));

                        if (currentSuggestions.length === 0) {
                            hideSuggestionBox();
                            return;
                        }

                        activeInput = input;
                        activeSuggestionIndex = -1;
                        
                        suggestionBox.innerHTML = '';
                        currentSuggestions.forEach((sugg, i) => {
                            const li = document.createElement('li');
                            li.textContent = sugg;
                            li.onmousedown = (me) => {
                                me.preventDefault();
                                selectSuggestion(sugg, input);
                            };
                            suggestionBox.appendChild(li);
                        });

                        const rect = input.getBoundingClientRect();
                        suggestionBox.style.left = rect.left + 'px';
                        suggestionBox.style.top = (rect.bottom + window.scrollY) + 'px';
                        suggestionBox.style.width = rect.width + 'px';
                        suggestionBox.style.display = 'block';
                    }

                    function selectSuggestion(sugg, input) {
                        const isGlobalChip = input.id === 'meta-participants';
                        const isRecordChip = input.classList.contains('record-chip-input');
                        
                        if (isGlobalChip) {
                            input.value = '';
                            if (window.addChip) window.addChip(sugg);
                        } else if (isRecordChip) {
                            input.value = '';
                            if (window.addRecordChip) window.addRecordChip(input.dataset.container, input.dataset.hidden, sugg);
                        } else {
                            const parts = input.value.split(/[,;]/);
                            parts.pop();
                            let newVal = parts.join(', ').trim();
                            if (newVal) newVal += ', ';
                            newVal += sugg + ', ';
                            input.value = newVal;
                            if (typeof validateForm === 'function') validateForm();
                        }
                        hideSuggestionBox();
                        input.focus();
                    }

                    function renderSuggestions() {
                        if (!suggestionBox) return;
                        const items = suggestionBox.querySelectorAll('li');
                        items.forEach((item, i) => {
                            if (i === activeSuggestionIndex) {
                                item.classList.add('selected');
                                item.scrollIntoView({block: 'nearest'});
                            } else {
                                item.classList.remove('selected');
                            }
                        });
                    }

                    function handleAutocompleteKey(e) {
                        if (!suggestionBox || suggestionBox.style.display === 'none') return;

                        if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            activeSuggestionIndex++;
                            if (activeSuggestionIndex >= currentSuggestions.length) activeSuggestionIndex = 0;
                            renderSuggestions();
                        } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            activeSuggestionIndex--;
                            if (activeSuggestionIndex < 0) activeSuggestionIndex = currentSuggestions.length - 1;
                            renderSuggestions();
                        } else if (e.key === 'Enter' || e.key === 'Tab') {
                            if (activeSuggestionIndex >= 0 && activeSuggestionIndex < currentSuggestions.length) {
                                e.preventDefault();
                                selectSuggestion(currentSuggestions[activeSuggestionIndex], e.target);
                            } else if (e.key === 'Tab' && currentSuggestions.length > 0) {
                                e.preventDefault();
                                selectSuggestion(currentSuggestions[0], e.target);
                            }
                        } else if (e.key === 'Escape') {
                            hideSuggestionBox();
                        }
                    }

                    document.addEventListener('input', function(e) {
                        if (e.target && e.target.classList.contains('autocomplete-input')) {
                            handleAutocompleteInput(e);
                        }
                    });

                    document.addEventListener('keydown', function(e) {
                        if (e.target && e.target.classList.contains('autocomplete-input')) {
                            const isGlobalChip = e.target.id === 'meta-participants';
                            const isRecordChip = e.target.classList.contains('record-chip-input');
                            const isChip = isGlobalChip || isRecordChip;

                            if (suggestionBox && suggestionBox.style.display === 'block') {
                                handleAutocompleteKey(e);
                            } else if (e.key === ',' || e.key === ';' || e.key === 'Enter') {
                                if (isChip) {
                                    e.preventDefault();
                                    const val = e.target.value.replace(/[,;]/g, '').trim();
                                    if (val) {
                                        e.target.value = '';
                                        if (isGlobalChip && window.addChip) {
                                            window.addChip(capitalizeName(val));
                                        } else if (isRecordChip && window.addRecordChip) {
                                            window.addRecordChip(e.target.dataset.container, e.target.dataset.hidden, capitalizeName(val));
                                        }
                                    }
                                } else {
                                    const parts = e.target.value.split(/[,;]/);
                                    const lastPart = parts.pop().trim();
                                    if (lastPart) {
                                        e.preventDefault();
                                        let newVal = parts.join(', ').trim();
                                        if (newVal) newVal += ', ';
                                        newVal += capitalizeName(lastPart) + ', ';
                                        e.target.value = newVal;
                                    }
                                }
                            } else if (e.key === 'Backspace' && isChip && e.target.value === '') {
                                if (isGlobalChip && window.removeLastChip) window.removeLastChip();
                                if (isRecordChip && window.removeLastRecordChip) window.removeLastRecordChip(e.target.dataset.container, e.target.dataset.hidden);
                            }
                        }
                    });

                    document.addEventListener('focusin', function(e) {
                        if (e.target && e.target.classList.contains('autocomplete-input')) {
                            handleAutocompleteInput(e);
                        }
                    });

                    document.addEventListener('focusout', function(e) {
                        if (e.target && e.target.classList.contains('record-chip-input')) {
                            const val = e.target.value.replace(/[,;]/g, '').trim();
                            if (val && window.addRecordChip) {
                                window.addRecordChip(e.target.dataset.container, e.target.dataset.hidden, capitalizeName(val));
                                e.target.value = '';
                            }
                        }
                        if (e.target && e.target.classList.contains('autocomplete-input')) {
                            setTimeout(() => { hideSuggestionBox(); }, 150);
                        }
                    });

                    window.addRecordChip = function(containerId, hiddenId, name) {
                        const hidden = document.getElementById(hiddenId);
                        if (!hidden) return;
                        let arr = (hidden.value || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s);
                        if (!arr.includes(name)) {
                            arr.push(name);
                            hidden.value = arr.join(', ');
                            window.renderRecordChips(containerId, hiddenId);
                            if (hiddenId.startsWith('edit-obs-') || hiddenId.startsWith('edit-ass-')) {
                                const recordId = hiddenId.replace('edit-obs-', '').replace('edit-ass-', '');
                                saveRowEdits(recordId, true);
                            } else {
                                validateForm();
                            }
                        }
                    };

                    window.removeRecordChip = function(e, containerId, hiddenId, index) {
                        e.stopPropagation();
                        const hidden = document.getElementById(hiddenId);
                        if (!hidden) return;
                        let arr = (hidden.value || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s);
                        arr.splice(index, 1);
                        hidden.value = arr.join(', ');
                        window.renderRecordChips(containerId, hiddenId);
                        if (hiddenId.startsWith('edit-obs-') || hiddenId.startsWith('edit-ass-')) {
                            const recordId = hiddenId.replace('edit-obs-', '').replace('edit-ass-', '');
                            saveRowEdits(recordId, true);
                        } else {
                            validateForm();
                        }
                    };

                    window.removeLastRecordChip = function(containerId, hiddenId) {
                        const hidden = document.getElementById(hiddenId);
                        if (!hidden) return;
                        let arr = (hidden.value || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s);
                        if (arr.length > 0) {
                            arr.pop();
                            hidden.value = arr.join(', ');
                            window.renderRecordChips(containerId, hiddenId);
                            if (hiddenId.startsWith('edit-obs-') || hiddenId.startsWith('edit-ass-')) {
                                const recordId = hiddenId.replace('edit-obs-', '').replace('edit-ass-', '');
                                saveRowEdits(recordId, true);
                            } else {
                                validateForm();
                            }
                        }
                    };

                    window.renderRecordChips = function(containerId, hiddenId) {
                        const container = document.getElementById(containerId);
                        const hidden = document.getElementById(hiddenId);
                        if (!container || !hidden) return;
                        let arr = (hidden.value || '').split(/[,;]/).map(s=>s.trim()).filter(s=>s);
                        
                        container.querySelectorAll('.chip').forEach(c => c.remove());
                        const input = container.querySelector('input[type="text"]');
                        
                        arr.forEach((name, idx) => {
                            const chip = document.createElement('div');
                            chip.className = 'chip';
                            chip.innerHTML = \`\${name} <span onclick="window.removeRecordChip(event, '\${containerId}', '\${hiddenId}', \${idx})">✕</span>\`;
                            container.insertBefore(chip, input);
                        });
                    };

                    function toggleCodeEdit(id) {
                        const pre = document.getElementById('pre-code-' + id);
                        const txt = document.getElementById('edit-code-' + id);
                        if (pre.style.display === 'none') {
                            pre.style.display = 'block';
                            txt.style.display = 'none';
                        } else {
                            pre.style.display = 'none';
                            txt.style.display = 'block';
                            txt.focus();
                        }
                    }

                    function saveRowEdits(id, skipUpdate = false) {
                        const obs = document.getElementById('edit-obs-' + id).value;
                        const ass = document.getElementById('edit-ass-' + id).value;
                        const file = document.getElementById('edit-file-' + id).value;
                        const lineVal = document.getElementById('edit-line-' + id).value;
                        const lineStart = lineVal ? parseInt(lineVal) - 1 : undefined;

                        const updates = {
                            observer: obs,
                            assignee: ass,
                            filePath: file,
                            lineStart: lineStart,
                            lineEnd: lineStart,
                            codeSnippet: document.getElementById('edit-code-' + id)?.value,
                            comment: document.getElementById('edit-comment-' + id)?.value,
                            observationImagePath: document.getElementById('image-path-obs-' + id)?.value,
                            resolutionImagePath: document.getElementById('image-path-res-' + id)?.value
                        };
                        
                        // Immediately update the summary row in DOM to reflect changes
                        const sumObs = document.getElementById('sum-obs-' + id);
                        if (sumObs) sumObs.innerText = obs || '-';
                        const sumAss = document.getElementById('sum-ass-' + id);
                        if (sumAss) sumAss.innerText = ass || '-';
                        const sumComment = document.getElementById('sum-comment-' + id);
                        if (sumComment) sumComment.innerText = updates.comment || '-';
                        
                        vscode.postMessage({
                            command: 'updateRecord',
                            projectName: '${activeProject}',
                            meetingName: '${activeMeeting}',
                            recordId: id,
                            updates: updates,
                            skipUpdate: skipUpdate
                        });
                    }

                    function deleteRecord(id) {
                        vscode.postMessage({
                            command: 'deleteRecord',
                            projectName: '${activeProject}',
                            meetingName: '${activeMeeting}',
                            recordId: id
                        });
                    }

                    function createMeetingFromGui() {
                        vscode.postMessage({ command: 'createMeetingFromGui', projectName: '${activeProject}' });
                    }

                    if (document.getElementById('meeting-title')) {
                        const titleInput = document.getElementById('meeting-title');
                        titleInput.addEventListener('change', function() {
                            vscode.postMessage({
                                command: 'renameMeeting',
                                projectName: '${activeProject}',
                                oldName: '${activeMeeting}',
                                newName: titleInput.value.trim()
                            });
                        });
                    }

                    if (document.getElementById('chips-container')) {
                        let participantsArray = window.initialParticipants || [];
                        const chipsContainer = document.getElementById('chips-container');
                        const partInput = document.getElementById('meta-participants');
                        const dateInput = document.getElementById('meta-date');
                        const timeStartInput = document.getElementById('meta-time-start');
                        const timeEndInput = document.getElementById('meta-time-end');

                        window.addChip = function(name) {
                            if (!participantsArray.includes(name)) {
                                participantsArray.push(name);
                                window.renderChips();
                            }
                        };

                        window.removeChip = function(index) {
                            participantsArray.splice(index, 1);
                            window.renderChips();
                        };

                        window.removeLastChip = function() {
                            if (participantsArray.length > 0) {
                                participantsArray.pop();
                                window.renderChips();
                            }
                        };

                        window.renderChips = function() {
                            chipsContainer.querySelectorAll('.chip').forEach(c => c.remove());
                            participantsArray.forEach((p, index) => {
                                const chip = document.createElement('div');
                                chip.className = 'chip';
                                chip.innerHTML = \`\${p} <span onclick="window.removeChip(\${index})">✕</span>\`;
                                chipsContainer.insertBefore(chip, partInput);
                            });
                            window.autoSave();
                        };

                        window.autoSave = function autoSave() {
                            const timeStr = \`\${timeStartInput.value} - \${timeEndInput.value}\`;

                            vscode.postMessage({ 
                                command: 'saveMetadata', 
                                projectName: '${activeProject}',
                                meetingName: '${activeMeeting}',
                                metadata: { 
                                    date: dateInput.value, 
                                    time: timeStr, 
                                    participants: participantsArray, 
                                    remoteUrl: document.getElementById('meta-remote').value,
                                    commitId: document.getElementById('meta-commit').value,
                                    baseCommit: document.getElementById('meta-base-commit').value,
                                    baseVersion: document.getElementById('meta-base-version')?.value || '',
                                    reviewVersion: document.getElementById('meta-review-version')?.value || '',
                                    makerName: document.getElementById('meta-maker-name')?.value || '',
                                    referenceDocument: document.getElementById('meta-reference-doc')?.value || ''
                                } 
                            });
                        };

                        partInput.addEventListener('blur', () => {
                            const val = partInput.value.replace(/[,;]/g, '').trim();
                            if (val) {
                                window.addChip(capitalizeName(val));
                                partInput.value = '';
                            } else {
                                window.autoSave();
                            }
                        });
                        dateInput.addEventListener('change', window.autoSave);
                        timeStartInput.addEventListener('change', window.autoSave);
                        timeEndInput.addEventListener('change', window.autoSave);

                        window.renderChips();
                    }

                    function showManualForm() {
                        vscode.postMessage({ command: 'showManualForm' });
                    }

                    function editRecord(recordId) {
                        vscode.postMessage({ command: 'editRecord', projectName: '${activeProject}', meetingName: '${activeMeeting}', recordId: recordId });
                    }

                    if (document.getElementById('commentInput')) {
                        document.getElementById('commentInput').addEventListener('keydown', function(e) {
                            if (e.ctrlKey && e.key === 'Enter') {
                                e.preventDefault();
                                saveRecord();
                            }
                        });
                    }

                    function saveRecord() {
                        const obs = document.getElementById('recordObserver').value;
                        const ass = document.getElementById('recordAssignee').value;
                        const file = document.getElementById('recordFile').value;
                        const lineVal = document.getElementById('recordLine').value;
                        const line = parseInt(lineVal) || 0;
                        const code = document.getElementById('recordCode').value;
                        const comment = document.getElementById('commentInput').value;
                        const obsImagePath = document.getElementById('image-path-obs-new')?.value || undefined;

                        if (!comment) {
                            alert("Observation cannot be empty!");
                            return;
                        }

                        const recordId = window.newRecordData?.id || Date.now().toString();

                        if (window.newRecordData?.id && !window.newRecordData.isNew) {
                            vscode.postMessage({
                                command: 'updateRecord',
                                projectName: '${activeProject}',
                                meetingName: '${activeMeeting}',
                                recordId: recordId,
                                updates: {
                                    observer: obs,
                                    assignee: ass,
                                    filePath: file,
                                    lineStart: line > 0 ? line - 1 : 0,
                                    lineEnd: line > 0 ? line - 1 : 0,
                                    codeSnippet: code,
                                    comment: comment,
                                    observationImagePath: obsImagePath
                                }
                            });
                            dismissForm();
                        } else {
                            const newRecord = {
                                id: Date.now().toString(),
                                filePath: file,
                                lineStart: line > 0 ? line - 1 : 0,
                                lineEnd: line > 0 ? line - 1 : 0,
                                codeSnippet: code,
                                comment: comment,
                                observationImagePath: obsImagePath,
                                timestamp: Date.now(),
                                isResolved: false,
                                observer: obs,
                                assignee: ass
                            };
                            
                            vscode.postMessage({
                                command: 'addRecord',
                                projectName: '${activeProject}',
                                meetingName: '${activeMeeting}',
                                record: newRecord
                            });
                        }
                    }

                    let commitTimeoutId = null;
                    function onCommitInput(recordId) {
                        const btn = document.getElementById('res-btn-' + recordId);
                        const inputCommit = document.getElementById('res-commit-' + recordId);
                        const inputVersion = document.getElementById('res-version-' + recordId);
                        const commitId = inputCommit ? inputCommit.value.trim() : '';
                        const version = inputVersion ? inputVersion.value.trim() : '';

                        if (!commitId && !version) {
                            btn.disabled = true;
                            btn.title = "need to insert commit ID or Version";
                            btn.innerHTML = "Resolve";
                            return;
                        }

                        if (commitId) {
                            btn.disabled = true;
                            btn.title = "Verifying...";
                            if (commitTimeoutId) clearTimeout(commitTimeoutId);
                            commitTimeoutId = setTimeout(() => {
                                vscode.postMessage({ command: 'verifyCommit', commitId: commitId, recordId: recordId });
                            }, 500);
                        } else if (version) {
                            if (commitTimeoutId) clearTimeout(commitTimeoutId);
                            btn.disabled = false;
                            btn.title = "";
                            btn.innerHTML = "Resolve";
                        }
                    }

                    window.addEventListener('message', event => {
                        const message = event.data;
                        if (message.command === 'commitVerificationResult') {
                            const btn = document.getElementById('res-btn-' + message.recordId);
                            if (btn) {
                                btn.disabled = !message.isValid;
                                btn.title = message.isValid ? "" : "Invalid Commit ID";
                                btn.innerHTML = message.isValid ? "Resolve" : "Invalid Commit";
                            }
                        } else if (message.command === 'setHeadCommitId') {
                            const input = document.getElementById('res-commit-' + message.recordId);
                            if (input) {
                                input.value = message.commitId;
                                onCommitInput(message.recordId);
                            }
                        }
                    });

                    function deleteCurrentMeeting() {
                        vscode.postMessage({ command: 'deleteMeetingFromWebview', projectName: '${activeProject}', meetingName: '${activeMeeting}' });
                    }
                    
                    function exportCurrentMeeting() {
                        vscode.postMessage({ command: 'exportCurrentMeeting' });
                    }

                    function useHeadCommit(recordId) {
                        vscode.postMessage({ command: 'getHeadCommitId', recordId: recordId });
                    }

                    function resolveRecord(recordId) {
                        const inputCommit = document.getElementById('res-commit-' + recordId);
                        const inputVersion = document.getElementById('res-version-' + recordId);
                        const inputCode = document.getElementById('res-code-' + recordId);
                        const inputComment = document.getElementById('res-comment-' + recordId);
                        const commitId = inputCommit ? inputCommit.value.trim() : '';
                        const version = inputVersion ? inputVersion.value.trim() : '';
                        
                        if (!commitId && !version) {
                            alert("Resolved Commit ID or Version is mandatory!");
                            return;
                        }
                        
                        const state = vscode.getState() || {};
                        vscode.setState({ ...state, expandedRowIndex: null });

                        vscode.postMessage({
                            command: 'updateRecord',
                            projectName: '${activeProject}',
                            meetingName: '${activeMeeting}',
                            recordId: recordId,
                            updates: { 
                                isResolved: true,
                                resolvedCommitId: commitId,
                                resolutionVersion: version,
                                codeSnippetAfter: (inputCode && inputCode.value) ? inputCode.value : '',
                                resolutionComment: inputComment ? inputComment.value : '',
                                resolutionImagePath: document.getElementById('image-path-res-' + recordId)?.value || undefined,
                                resolvedDate: new Date().toLocaleString()
                            }
                        });
                    }

                    function unresolveRecord(recordId) {
                        vscode.postMessage({
                            command: 'updateRecord',
                            projectName: '${activeProject}',
                            meetingName: '${activeMeeting}',
                            recordId: recordId,
                            updates: { isResolved: false }
                        });
                    }

                    function toggleAfterCode(id) {
                        const el = document.getElementById('res-code-container-' + id);
                        el.style.display = el.style.display === 'none' ? 'block' : 'none';
                    }

                    function dismissForm() {
                        vscode.postMessage({ command: 'dismissForm' });
                    }

                    function toggleRow(index) {
                        const details = document.getElementById('details-' + index);
                        
                        document.querySelectorAll('.details-row').forEach(row => {
                            if (row.id !== 'details-' + index) {
                                row.style.display = 'none';
                            }
                        });

                        if (details.style.display === 'none') {
                            details.style.display = 'table-row';
                            const state = vscode.getState() || {};
                            vscode.setState({ ...state, expandedRowIndex: index });
                        } else {
                            details.style.display = 'none';
                            const state = vscode.getState() || {};
                            vscode.setState({ ...state, expandedRowIndex: null });
                        }
                    }

                    function jumpToCode(filePath, lineStart, lineEnd) {
                        vscode.postMessage({ command: 'jumpToCode', filePath, lineStart, lineEnd });
                    }

                    // Handle image pasting globally for any textarea
                    document.addEventListener('paste', function(e) {
                        if (e.target.tagName.toLowerCase() === 'textarea') {
                            let hasImage = false;
                            for (let i = 0; i < e.clipboardData.items.length; i++) {
                                let item = e.clipboardData.items[i];
                                if (item.type.indexOf('image') !== -1) {
                                    hasImage = true;
                                    let blob = item.getAsFile();
                                    let reader = new FileReader();
                                    reader.onload = function(event) {
                                        vscode.postMessage({
                                            command: 'saveImage',
                                            textareaId: e.target.id,
                                            base64: event.target.result
                                        });
                                    };
                                    reader.readAsDataURL(blob);
                                    e.preventDefault();
                                    break;
                                }
                            }
                        }
                    });

                    function removeImage(inputId, containerId) {
                        const input = document.getElementById(inputId);
                        if(input) input.value = '';
                        const container = document.getElementById(containerId);
                        if(container) container.innerHTML = '';
                        
                        const parts = inputId.split('-');
                        const id = parts[parts.length - 1];
                        if (id !== 'new') {
                            saveRowEdits(id, true);
                        }
                    }

                    window.addEventListener('message', event => {
                        const message = event.data;
                        if (message.command === 'imageSaved') {
                            const textareaId = message.textareaId;
                            let prefix = '';
                            let id = '';
                            if (textareaId === 'commentInput') {
                                prefix = 'obs';
                                id = 'new';
                            } else if (textareaId.startsWith('edit-comment-')) {
                                prefix = 'obs';
                                id = textareaId.replace('edit-comment-', '');
                            } else if (textareaId.startsWith('res-comment-')) {
                                prefix = 'res';
                                id = textareaId.replace('res-comment-', '');
                            }
                            
                            const previewContainer = document.getElementById('preview-' + prefix + '-' + id);
                            const hiddenInput = document.getElementById('image-path-' + prefix + '-' + id);

                            if (previewContainer && hiddenInput) {
                                hiddenInput.value = message.imagePath;
                                previewContainer.innerHTML = \`
                                    <div style="position:relative; display:inline-block; margin-top:10px;">
                                        <img src="\${message.webviewUri}" style="max-height:150px; border:1px solid var(--vscode-widget-border); border-radius:4px;" />
                                        <button onclick="removeImage('image-path-\${prefix}-\${id}', 'preview-\${prefix}-\${id}')" style="position:absolute; top:-5px; right:-5px; width:20px; height:20px; padding:0; background:var(--vscode-errorForeground); color:white; border-radius:50%; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:12px; line-height:1;">✕</button>
                                    </div>
                                \`;
                                if (id !== 'new') {
                                    saveRowEdits(id, true);
                                }
                            }
                        }
                    });

                    function toggleLanguage() {
                        vscode.postMessage({ command: 'toggleLanguage' });
                    }
                </script>
            </body>
            </html>`;
    }
}
