import * as vscode from 'vscode';
import * as fs from 'fs';
import { MomStore } from './momStore';
import { getCurrentCommitId, getGitRemoteUrl } from './gitHelper';
import { MomWebviewPanel } from './momWebview';
import { MomExporter } from './momExporter';
import { MomTreeProvider, ProjectNode, MeetingNode } from './momTreeProvider';
import { I18n } from './i18n';
import * as path from 'path';

export function activate(context: vscode.ExtensionContext) {
    console.log('code-review-mom is now active!');
    
    I18n.init(context);

    const store = new MomStore(context);
    const treeProvider = new MomTreeProvider(store);
    
    const treeView = vscode.window.createTreeView("codeReviewMom.sidebarView", { treeDataProvider: treeProvider });
    treeProvider.treeView = treeView;
    context.subscriptions.push(treeView);

    let refreshCmd = vscode.commands.registerCommand('codeReviewMom.refreshTree', () => {
        treeProvider.refresh();
    });

    let toggleLanguageCmd = vscode.commands.registerCommand('codeReviewMom.toggleLanguage', () => {
        I18n.toggleLanguage();
    });

    I18n.onLanguageChanged(() => {
        treeProvider.refresh();
        MomWebviewPanel.updateAllLanguages();
    });

    let addProjectCmd = vscode.commands.registerCommand('codeReviewMom.addProject', async () => {
        const projectName = await vscode.window.showInputBox({ 
            prompt: 'Enter Project Folder Name (e.g., Auth-Service)'
        });
        
        if (projectName) {
            if (store.createProject(projectName)) {
                store.setActiveProjectName(projectName);
                treeProvider.refresh();
            } else {
                vscode.window.showErrorMessage('Project already exists or failed to create.');
            }
        }
    });

    let addMeetingCmd = vscode.commands.registerCommand('codeReviewMom.addMeeting', async (args: any) => {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            vscode.window.showErrorMessage('Please open a workspace folder first.');
            return;
        }

        let projectName = '';
        if (args && args.projectName) {
            projectName = args.projectName;
        } else if (args instanceof ProjectNode) {
            projectName = args.projectName;
        } else {
            projectName = store.getActiveProjectName() || '';
        }

        if (!projectName) {
            vscode.window.showErrorMessage('No active project found to add a meeting.');
            return;
        }

        const suffix = await vscode.window.showInputBox({ 
            prompt: 'Enter Meeting suffix (e.g., initial-review)',
            placeHolder: 'Name will be auto-prefixed with YYYYMMDD_HHMM_'
        });
        
        if (suffix) {
            const remoteUrl = await getGitRemoteUrl(workspaceFolder.uri.fsPath);
            const commitId = await getCurrentCommitId(workspaceFolder.uri.fsPath);
            const createdName = store.createMeeting(projectName, suffix, remoteUrl, commitId);
            if (createdName) {
                store.setActiveMeetingName(createdName);
                treeProvider.refresh();
                MomWebviewPanel.createOrShow(context.extensionUri, store, projectName, createdName);
            }
        }
    });

    let deleteMeetingCmd = vscode.commands.registerCommand('codeReviewMom.deleteMeeting', async (args: any) => {
        let projectName = '';
        let meetingName = '';

        if (args && args.projectName && args.meetingName) {
            projectName = args.projectName;
            meetingName = args.meetingName;
        } else if (args instanceof MeetingNode) {
            projectName = args.projectName;
            meetingName = args.meetingName;
        } else {
            projectName = store.getActiveProjectName() || '';
            meetingName = store.getActiveMeetingName() || '';
        }

        if (!projectName || !meetingName) {
            vscode.window.showErrorMessage('No meeting selected to delete.');
            return;
        }

        const confirm = await vscode.window.showWarningMessage(`Are you sure you want to permanently delete meeting '${meetingName}'?`, { modal: true }, 'Delete');
        if (confirm === 'Delete') {
            if (store.deleteMeeting(projectName, meetingName)) {
                vscode.window.showInformationMessage(`Meeting '${meetingName}' deleted.`);
                if (store.getActiveMeetingName() === meetingName) {
                    store.setActiveMeetingName('');
                }
                treeProvider.refresh();
            } else {
                vscode.window.showErrorMessage(`Failed to delete meeting '${meetingName}'.`);
            }
        }
    });


    let addCmd = vscode.commands.registerCommand('codeReviewMom.addCodeRef', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage('No active editor found.');
            return;
        }

        const workspaceFolder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
        if (!workspaceFolder) {
            vscode.window.showErrorMessage('Please open a workspace folder first.');
            return;
        }

        let activeProject = store.getActiveProjectName();
        let activeMeeting = store.getActiveMeetingName();

        if (!activeProject || !activeMeeting) {
            vscode.window.showInformationMessage('Please add or select a Meeting from the sidebar first.');
            return;
        }

        const data = store.getMomData(activeProject, activeMeeting);
        if (!data || (!data.metadata.commitId && !data.metadata.reviewVersion)) {
            vscode.window.showErrorMessage('Please enter a "Commit for Review" or "Version for Review" in the meeting metadata before adding observations.');
            return;
        }

        const selection = editor.selection;
        const text = editor.document.getText(selection);
        
        if (!text) {
            vscode.window.showErrorMessage('Please highlight the code snippet you want to review.');
            return;
        }

        const relativePath = path.relative(workspaceFolder.uri.fsPath, editor.document.uri.fsPath);
        const recordData = {
            id: Date.now().toString(),
            filePath: relativePath,
            lineStart: selection.start.line,
            lineEnd: selection.end.line,
            codeSnippet: text,
            timestamp: Date.now(),
            isResolved: false,
            isNew: true
        };

        MomWebviewPanel.createOrShow(context.extensionUri, store, activeProject, activeMeeting);
        if (MomWebviewPanel.currentPanel) {
            MomWebviewPanel.currentPanel.showNewRecordForm(recordData);
        }
    });

    let clickProjCmd = vscode.commands.registerCommand('codeReviewMom.clickProject', (node: ProjectNode) => {
        if (treeProvider.treeView) {
            treeProvider.treeView.reveal(node, { expand: true });
        }
        const meetings = store.getMeetingsForProject(node.projectName);
        let latest = undefined;
        if (meetings.length > 0) {
            meetings.sort((a, b) => b.localeCompare(a));
            latest = meetings[0];
        }
        MomWebviewPanel.createOrShow(context.extensionUri, store, node.projectName, latest);
    });

    let clickMeetingCmd = vscode.commands.registerCommand('codeReviewMom.clickMeeting', (node: MeetingNode) => {
        MomWebviewPanel.createOrShow(context.extensionUri, store, node.projectName, node.meetingName);
    });

    let jumpCmd = vscode.commands.registerCommand('codeReviewMom.jumpToRecord', (filePath: string, lineStart: number, lineEnd: number) => {
        if (!vscode.workspace.workspaceFolders) return;
        const rootPath = vscode.workspace.workspaceFolders[0].uri.fsPath;
        const fullPath = vscode.Uri.file(path.join(rootPath, filePath));
        
        vscode.workspace.openTextDocument(fullPath).then(doc => {
            vscode.window.showTextDocument(doc, vscode.ViewColumn.One).then(editor => {
                const startPos = new vscode.Position(lineStart, 0);
                const endPos = new vscode.Position(lineEnd, 0);
                editor.selection = new vscode.Selection(startPos, endPos);
                editor.revealRange(new vscode.Range(startPos, endPos), vscode.TextEditorRevealType.InCenter);
            });
        });
    });

    let settingsCmd = vscode.commands.registerCommand('codeReviewMom.openSettings', () => {
        vscode.commands.executeCommand('workbench.action.openSettings', 'codeReviewMom.defaultParticipants');
    });

    let moveRecordCmd = vscode.commands.registerCommand('codeReviewMom.moveRecord', async (node: any) => {
        if (!node || !node.projectName || !node.meetingName || !node.record) return;

        const meetings = store.getMeetingsForProject(node.projectName);
        const otherMeetings = meetings.filter(m => m !== node.meetingName);

        if (otherMeetings.length === 0) {
            vscode.window.showInformationMessage('No other meetings available in this project to move the record to.');
            return;
        }

        const selectedMeeting = await vscode.window.showQuickPick(otherMeetings, {
            placeHolder: `Select target meeting in project ${node.projectName}`
        });

        if (selectedMeeting) {
            store.deleteRecord(node.projectName, node.meetingName, node.record.id);
            store.addRecord(node.projectName, selectedMeeting, node.record);
            
            vscode.commands.executeCommand('codeReviewMom.refreshTree');
            if (MomWebviewPanel.currentPanel && store.getActiveProjectName() === node.projectName && 
                (store.getActiveMeetingName() === node.meetingName || store.getActiveMeetingName() === selectedMeeting)) {
                MomWebviewPanel.currentPanel._update();
            }
        }
    });

    let exportMeetingCmd = vscode.commands.registerCommand('codeReviewMom.exportMeeting', async (node?: MeetingNode) => {
        let projectName = node?.projectName;
        let meetingName = node?.meetingName;
        
        if (!projectName || !meetingName) {
            projectName = store.getActiveProjectName();
            meetingName = store.getActiveMeetingName();
        }
        
        if (!projectName || !meetingName) {
            vscode.window.showErrorMessage('No meeting selected to export.');
            return;
        }

        const data = store.getMomData(projectName, meetingName);
        if (!data) return;

        const exportDir = await MomExporter.getExportDirectory(projectName);
        if (!exportDir) return;

        const html = MomExporter.generateMeetingHtml(projectName, meetingName, data);
        const filePath = path.join(exportDir, `${projectName}_${meetingName}.html`);
        fs.writeFileSync(filePath, html, 'utf8');

        vscode.window.showInformationMessage(`Exported ${meetingName} successfully!`);
        vscode.env.openExternal(vscode.Uri.file(exportDir));
    });

    let exportAllMeetingsCmd = vscode.commands.registerCommand('codeReviewMom.exportAllMeetings', async (node?: ProjectNode) => {
        let projectName = node?.projectName;
        if (!projectName) {
            projectName = store.getActiveProjectName();
        }

        if (!projectName) {
            vscode.window.showErrorMessage('No project selected to export.');
            return;
        }

        const meetings = store.getMeetingsForProject(projectName);
        if (meetings.length === 0) {
            vscode.window.showInformationMessage('No meetings in this project to export.');
            return;
        }

        const exportDir = await MomExporter.getExportDirectory(projectName);
        if (!exportDir) return;

        const indDir = path.join(exportDir, 'Individual_Meetings');
        fs.mkdirSync(indDir, { recursive: true });

        const meetingDataList: {name: string, data: any}[] = [];

        for (const m of meetings) {
            const data = store.getMomData(projectName, m);
            if (data) {
                meetingDataList.push({ name: m, data });
                const indHtml = MomExporter.generateMeetingHtml(projectName, m, data);
                fs.writeFileSync(path.join(indDir, `${projectName}_${m}.html`), indHtml, 'utf8');
            }
        }

        if (meetingDataList.length > 0) {
            const combinedHtml = MomExporter.generateCombinedHtml(projectName, meetingDataList);
            fs.writeFileSync(path.join(exportDir, `${projectName}_All_Combined.html`), combinedHtml, 'utf8');
        }

        vscode.window.showInformationMessage(`Exported all meetings for ${projectName} successfully!`);
        vscode.env.openExternal(vscode.Uri.file(exportDir));
    });

    context.subscriptions.push(addCmd, addProjectCmd, addMeetingCmd, deleteMeetingCmd, refreshCmd, jumpCmd, clickProjCmd, clickMeetingCmd, settingsCmd, moveRecordCmd, exportMeetingCmd, exportAllMeetingsCmd, toggleLanguageCmd);
}

export function deactivate() {}
