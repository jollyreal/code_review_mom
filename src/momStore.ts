import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export function getDisplayMeetingName(meetingName: string): string {
    return meetingName.replace(/^\d{8}_\d{4}_/, '');
}

export interface MomMetadata {
    date: string;
    time: string;
    participants: string[];
    remoteUrl: string;
    commitId?: string;
    baseCommit?: string;
    baseVersion?: string;
    reviewVersion?: string;
    makerName?: string;
    referenceDocument?: string;
}

export interface MomRecord {
    id: string;
    filePath: string;
    lineStart: number;
    lineEnd: number;
    codeSnippet: string;
    comment: string;
    timestamp: number;
    isResolved?: boolean;
    assignee?: string;
    observer?: string;
    resolvedCommitId?: string;
    resolutionVersion?: string;
    codeSnippetAfter?: string;
    resolutionComment?: string;
    resolvedDate?: string;
    observationImagePath?: string;
    resolutionImagePath?: string;
}

export interface MomData {
    metadata: MomMetadata;
    records: MomRecord[];
}

export class MomStore {
    private context: vscode.ExtensionContext;
    
    constructor(context: vscode.ExtensionContext) {
        this.context = context;
    }

    public getMomRootDirectory(): string | undefined {
        if (!vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length === 0) {
            return undefined;
        }
        const rootPath = vscode.workspace.workspaceFolders[0].uri.fsPath;
        const momDir = path.join(rootPath, '.vscode', 'code_review_mom');
        if (!fs.existsSync(momDir)) {
            fs.mkdirSync(momDir, { recursive: true });
        }
        return momDir;
    }

    public getAvailableProjects(): string[] {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return [];
        try {
            const items = fs.readdirSync(rootDir);
            return items.filter(item => {
                const stat = fs.statSync(path.join(rootDir, item));
                return stat.isDirectory();
            });
        } catch (e) {
            return [];
        }
    }

    public getMeetingsForProject(projectName: string): string[] {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return [];
        const projectDir = path.join(rootDir, projectName);
        if (!fs.existsSync(projectDir)) return [];
        try {
            const files = fs.readdirSync(projectDir);
            return files.filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
        } catch (e) {
            return [];
        }
    }

    public createProject(projectName: string): boolean {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return false;
        const projectDir = path.join(rootDir, projectName);
        if (!fs.existsSync(projectDir)) {
            fs.mkdirSync(projectDir, { recursive: true });
            return true;
        }
        return false;
    }

    public createMeeting(projectName: string, suffix: string, remoteUrl: string = '', commitId: string = ''): string | null {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return null;
        
        const projectDir = path.join(rootDir, projectName);
        if (!fs.existsSync(projectDir)) {
            fs.mkdirSync(projectDir, { recursive: true });
        }

        const now = new Date();
        const pad = (n: number) => n.toString().padStart(2, '0');
        const yyyy = now.getFullYear();
        const mm = pad(now.getMonth() + 1);
        const dd = pad(now.getDate());
        const HH = pad(now.getHours());
        const MM = pad(now.getMinutes());
        
        const prefix = `${yyyy}${mm}${dd}_${HH}${MM}_`;
        const name = `${prefix}${suffix}`;
        
        const filePath = path.join(projectDir, `${name}.json`);
        
        // Fix Date bug: Ensure YYYY-MM-DD in local time
        const dateStr = `${yyyy}-${mm}-${dd}`;
        const nextHour = (now.getHours() + 1) % 24;
        const timeStr = `${pad(now.getHours())}:00 - ${pad(nextHour)}:00`;

        const defaultParticipantsStr = vscode.workspace.getConfiguration('codeReviewMom').get<string>('defaultParticipants') || '';
        const defaultParticipants = defaultParticipantsStr.split(',').map(s => s.trim()).filter(s => s);

        const initialData: MomData = {
            metadata: {
                date: dateStr,
                time: timeStr,
                participants: defaultParticipants,
                remoteUrl: remoteUrl,
                commitId: commitId
            },
            records: []
        };

        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, JSON.stringify(initialData, null, 2), 'utf8');
            return name;
        }
        return null;
    }

    public getMomData(projectName: string, meetingName: string): MomData | null {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return null;
        const filePath = path.join(rootDir, projectName, `${meetingName}.json`);
        if (fs.existsSync(filePath)) {
            try {
                const content = fs.readFileSync(filePath, 'utf8');
                const data = JSON.parse(content);
                return data as MomData;
            } catch (e) {
                console.error('Failed to parse MOM JSON', e);
            }
        }
        return null;
    }

    public renameMeeting(projectName: string, oldName: string, newName: string): boolean {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return false;
        
        const prefixMatch = oldName.match(/^\d{8}_\d{4}_/);
        if (prefixMatch && !newName.match(/^\d{8}_\d{4}_/)) {
            newName = prefixMatch[0] + newName;
        }

        const oldPath = path.join(rootDir, projectName, `${oldName}.json`);
        const newPath = path.join(rootDir, projectName, `${newName}.json`);
        
        if (fs.existsSync(oldPath) && !fs.existsSync(newPath)) {
            try {
                fs.renameSync(oldPath, newPath);
                return true;
            } catch (e) {
                console.error('Failed to rename meeting', e);
            }
        }
        return false;
    }

    public deleteMeeting(projectName: string, meetingName: string): boolean {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return false;
        
        const filePath = path.join(rootDir, projectName, `${meetingName}.json`);
        if (fs.existsSync(filePath)) {
            try {
                fs.unlinkSync(filePath);
                return true;
            } catch (e) {
                console.error('Failed to delete meeting', e);
            }
        }
        return false;
    }

    private ensurePlaceholder(data: MomData) {
        const hasTarget = data.metadata.commitId || data.metadata.reviewVersion;
        const nonPlaceholderCount = data.records.filter(r => r.comment !== 'No observation').length;

        if (nonPlaceholderCount > 0) {
            data.records = data.records.filter(r => r.comment !== 'No observation');
        } else if (hasTarget) {
            if (data.records.length === 0) {
                data.records.push({
                    id: 'rec-' + Date.now().toString() + '-' + Math.random().toString(36).substr(2, 5),
                    filePath: '',
                    lineStart: 0,
                    lineEnd: 0,
                    codeSnippet: '',
                    comment: 'No observation',
                    timestamp: Date.now(),
                    isResolved: true,
                    resolvedCommitId: data.metadata.commitId,
                    resolutionVersion: data.metadata.reviewVersion,
                    resolutionComment: 'Automatically resolved (No issues found).',
                    resolvedDate: new Date().toLocaleString()
                });
            } else {
                const p = data.records[0];
                p.resolvedCommitId = data.metadata.commitId;
                p.resolutionVersion = data.metadata.reviewVersion;
            }
        } else {
            data.records = [];
        }
    }

    public saveMomData(projectName: string, meetingName: string, data: MomData) {
        this.ensurePlaceholder(data);
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return;
        const filePath = path.join(rootDir, projectName, `${meetingName}.json`);
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    }

    private syncParticipants(data: MomData, record: MomRecord) {
        if (!data.metadata.participants) {
            data.metadata.participants = [];
        }
        const currentParticipants = new Set(data.metadata.participants.map(p => p.toLowerCase()));
        
        const processNames = (namesString?: string) => {
            if (!namesString) return;
            const names = namesString.split(/[,;]/).map(s => s.trim()).filter(s => s);
            for (const name of names) {
                const capitalized = name.split(' ').map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
                if (!currentParticipants.has(capitalized.toLowerCase())) {
                    data.metadata.participants.push(capitalized);
                    currentParticipants.add(capitalized.toLowerCase());
                }
            }
        };

        processNames(record.observer);
    }

    public deleteRecord(projectName: string, meetingName: string, recordId: string) {
        const data = this.getMomData(projectName, meetingName);
        if (!data) return;
        data.records = data.records.filter(r => r.id !== recordId);
        this.saveMomData(projectName, meetingName, data);
    }

    public saveImage(base64Data: string): string | null {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return null;
        const imagesDir = path.join(rootDir, 'images');
        if (!fs.existsSync(imagesDir)) {
            fs.mkdirSync(imagesDir, { recursive: true });
        }
        const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (!matches || matches.length !== 3) {
            return null;
        }
        let ext = matches[1].split('/')[1] || 'png';
        if (ext === 'jpeg') ext = 'jpg';
        const buffer = Buffer.from(matches[2], 'base64');
        const filename = `img_${Date.now()}.${ext}`;
        const filePath = path.join(imagesDir, filename);
        fs.writeFileSync(filePath, new Uint8Array(buffer));
        
        return '.vscode/code_review_mom/images/' + filename;
    }

    public addRecord(projectName: string, meetingName: string, record: MomRecord) {
        const data = this.getMomData(projectName, meetingName);
        if (data) {
            data.records.push(record);
            this.syncParticipants(data, record);
            this.saveMomData(projectName, meetingName, data);
        }
    }

    public updateRecord(projectName: string, meetingName: string, recordId: string, updates: Partial<MomRecord>) {
        const data = this.getMomData(projectName, meetingName);
        if (data) {
            const idx = data.records.findIndex(r => r.id === recordId);
            if (idx >= 0) {
                data.records[idx] = { ...data.records[idx], ...updates };
                this.syncParticipants(data, data.records[idx]);
                this.saveMomData(projectName, meetingName, data);
            }
        }
    }

    public updateMetadata(projectName: string, meetingName: string, metadata: MomMetadata) {
        const data = this.getMomData(projectName, meetingName);
        if (data) {
            data.metadata = metadata;
            this.saveMomData(projectName, meetingName, data);
        }
    }

    // Active state tracking
    public getActiveProjectName(): string | undefined {
        return this.context.workspaceState.get<string>('activeProjectName');
    }
    public setActiveProjectName(name: string) {
        this.context.workspaceState.update('activeProjectName', name);
    }

    public getActiveMeetingName(): string | undefined {
        return this.context.workspaceState.get<string>('activeMeetingName');
    }
    public setActiveMeetingName(name: string) {
        this.context.workspaceState.update('activeMeetingName', name);
    }

    public getRecentParticipants(): string[] {
        const rootDir = this.getMomRootDirectory();
        if (!rootDir) return [];
        const names = new Set<string>();
        
        try {
            const projects = this.getAvailableProjects();
            for (const proj of projects) {
                const meetings = this.getMeetingsForProject(proj);
                for (const meet of meetings) {
                    const data = this.getMomData(proj, meet);
                    if (data) {
                        if (data.metadata?.participants) {
                            data.metadata.participants.forEach(p => {
                                if (p.trim()) names.add(p.trim());
                            });
                        }
                        for (const r of data.records) {
                            if (r.observer) r.observer.split(/[,;]/).forEach(p => {
                                if (p.trim()) names.add(p.trim());
                            });
                            if (r.assignee) r.assignee.split(/[,;]/).forEach(p => {
                                if (p.trim()) names.add(p.trim());
                            });
                        }
                    }
                }
            }
        } catch(e) {
            console.error('Failed to get recent participants', e);
        }
        
        return Array.from(names);
    }

    public addRecentParticipant(participant: string) {
        // No-op, dynamically generated
    }

    public removeRecentParticipant(participant: string) {
        // No-op, dynamically generated
    }

    public clearRecentParticipants() {
        // No-op, dynamically generated
    }
}
