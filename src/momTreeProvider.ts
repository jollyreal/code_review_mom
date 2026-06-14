import * as vscode from 'vscode';
import { MomStore, MomRecord } from './momStore';
import { I18n } from './i18n';

export class MomTreeProvider implements vscode.TreeDataProvider<MomTreeNode> {
    private _onDidChangeTreeData: vscode.EventEmitter<MomTreeNode | undefined | void> = new vscode.EventEmitter<MomTreeNode | undefined | void>();
    readonly onDidChangeTreeData: vscode.Event<MomTreeNode | undefined | void> = this._onDidChangeTreeData.event;
    public treeView?: vscode.TreeView<MomTreeNode>;

    constructor(private store: MomStore) {}

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: MomTreeNode): vscode.TreeItem {
        return element;
    }

    getChildren(element?: MomTreeNode): Thenable<MomTreeNode[]> {
        if (!element) {
            const projects = this.store.getAvailableProjects();
            projects.sort((a, b) => a.localeCompare(b));
            return Promise.resolve(projects.map(p => new ProjectNode(p)));
        } else if (element instanceof ProjectNode) {
            const meetings = this.store.getMeetingsForProject(element.projectName);
            meetings.sort((a, b) => a.localeCompare(b)); // Chronological (oldest at top)
            if (meetings.length === 0) {
                return Promise.resolve([new EmptyNode(I18n.t('tree.noMeetings') || 'No meetings yet')]);
            }
            return Promise.resolve(meetings.map(m => {
                const data = this.store.getMomData(element.projectName, m);
                const totalCount = data ? data.records.length : 0;
                const resolvedCount = data ? data.records.filter(r => r.isResolved).length : 0;
                return new MeetingNode(element.projectName, m, resolvedCount, totalCount);
            }));
        } else if (element instanceof MeetingNode) {
            const data = this.store.getMomData(element.projectName, element.meetingName);
            if (data && data.records.length > 0) {
                return Promise.resolve(data.records.map((r, i) => new RecordNode(element.projectName, element.meetingName, r, i)));
            }
            return Promise.resolve([new EmptyNode(I18n.t('tree.noComments') || 'No comments yet')]);
        }
        return Promise.resolve([]);
    }
}

export abstract class MomTreeNode extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(label, collapsibleState);
    }
}

export class ProjectNode extends MomTreeNode {
    constructor(public readonly projectName: string) {
        super(projectName, vscode.TreeItemCollapsibleState.Collapsed);
        this.contextValue = 'projectNode';
        this.iconPath = new vscode.ThemeIcon('project');
        this.command = {
            command: 'codeReviewMom.clickProject',
            title: 'Open Project',
            arguments: [this]
        };
    }
}

export class MeetingNode extends MomTreeNode {
    constructor(public readonly projectName: string, public readonly meetingName: string, public readonly resolvedCount: number = 0, public readonly totalCount: number = 0) {
        super(meetingName, vscode.TreeItemCollapsibleState.Collapsed);
        this.contextValue = 'meetingNode';
        this.iconPath = new vscode.ThemeIcon('calendar');
        if (totalCount > 0) {
            this.description = `(${resolvedCount}/${totalCount})`;
            this.tooltip = `${meetingName} (${resolvedCount}/${totalCount} resolved)`;
        } else {
            this.tooltip = meetingName;
        }
        this.command = {
            command: 'codeReviewMom.clickMeeting',
            title: 'Open Meeting',
            arguments: [this]
        };
    }
}

export class RecordNode extends MomTreeNode {
    constructor(
        public readonly projectName: string,
        public readonly meetingName: string,
        public readonly record: MomRecord,
        public readonly index: number
    ) {
        super(`${index + 1}. Line ${record.lineStart + 1}: ${record.comment || 'No comment'}`, vscode.TreeItemCollapsibleState.None);
        this.tooltip = `${record.filePath} - ${record.comment}`;
        this.description = record.filePath;
        this.contextValue = 'recordNode';
        this.iconPath = new vscode.ThemeIcon('comment');
        this.command = {
            command: 'codeReviewMom.jumpToRecord',
            title: 'Jump to Code',
            arguments: [record.filePath, record.lineStart, record.lineEnd]
        };
    }
}

export class EmptyNode extends MomTreeNode {
    constructor(label: string) {
        super(label, vscode.TreeItemCollapsibleState.None);
        this.contextValue = 'emptyNode';
    }
}
