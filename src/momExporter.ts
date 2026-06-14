import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { MomData, MomRecord, getDisplayMeetingName } from './momStore';
import { I18n } from './i18n';
import { marked } from 'marked';

export class MomExporter {
    
    private static getHtmlStyle(): string {
        return `
            <style>
                :root {
                    --bg-color: #ffffff;
                    --text-color: #000000;
                    --border-color: #cccccc;
                    --highlight-bg: #f8f9fa;
                    --code-bg: #f5f5f5;
                }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                    background-color: var(--bg-color);
                    color: var(--text-color);
                    line-height: 1.6;
                    padding: 20px;
                    max-width: 1000px;
                    margin: 0 auto;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                @media print {
                    @page { margin: 0; }
                    body { max-width: 100%; padding: 1.5cm; }
                    .page-break { page-break-before: always; }
                    .no-break { page-break-inside: avoid; }
                    thead { display: table-header-group; }
                    tfoot { display: table-footer-group; }
                }
                .print-header-footer {
                    text-align: center;
                    font-size: 14px;
                    color: var(--text-color);
                    font-weight: bold;
                }
                .print-header { padding-bottom: 10px; border-bottom: 1px dashed var(--border-color); margin-bottom: 20px; }
                .print-footer { padding-top: 10px; border-top: 1px dashed var(--border-color); margin-top: 20px; }
                @media screen {
                    .print-header-footer { display: none; }
                }
                .meeting-header-container {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    border-bottom: 2px solid var(--text-color);
                    padding-bottom: 20px;
                    margin-bottom: 30px;
                }
                .meeting-meta { 
                    flex: 1; 
                    margin-right: 20px; 
                    overflow-wrap: break-word;
                    word-wrap: break-word;
                }
                .meeting-meta h1 { margin: 0 0 10px 0; font-size: 24px; word-break: break-word; }
                .meeting-meta p { margin: 4px 0; font-size: 14px; }
                
                .signature-block {
                    display: flex;
                    gap: 20px;
                }
                .hanko-box {
                    border: 2px solid var(--text-color);
                    width: 70px;
                    height: 70px;
                    display: flex;
                    flex-direction: column;
                }
                .hanko-title {
                    text-align: center;
                    font-size: 12px;
                    border-bottom: 1px solid var(--text-color);
                    padding: 2px 0;
                    font-weight: bold;
                }
                .hanko-stamp {
                    flex: 1;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    font-size: 14px;
                    color: var(--text-color);
                }

                .observation {
                    border: 1px solid var(--border-color);
                    margin-bottom: 20px;
                    padding: 15px;
                    background-color: var(--highlight-bg);
                    page-break-inside: avoid;
                }
                .obs-header {
                    display: flex;
                    justify-content: space-between;
                    border-bottom: 1px solid var(--border-color);
                    padding-bottom: 10px;
                    margin-bottom: 10px;
                    font-weight: bold;
                }
                .obs-meta {
                    font-size: 13px;
                    color: #555;
                    margin-bottom: 10px;
                }
                .badge {
                    padding: 3px 8px;
                    border-radius: 12px;
                    font-size: 12px;
                    color: white;
                }
                .badge.resolved { background-color: #28a745; }
                .badge.pending { background-color: #dc3545; }
                
                pre {
                    background-color: var(--code-bg);
                    padding: 10px;
                    border-radius: 4px;
                    overflow-x: auto;
                    font-size: 13px;
                    border: 1px solid var(--border-color);
                    white-space: pre;
                }
                .comment-box {
                    margin-top: 10px;
                    padding: 10px;
                    background: #fff;
                    border-left: 4px solid #007acc;
                }
            </style>
        `;
    }

    private static renderImageHtml(imagePath: string | undefined): string {
        if (!imagePath) return '';
        try {
            const vscode = require('vscode');
            const fs = require('fs');
            const path = require('path');
            const rootDir = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
            if (rootDir) {
                const fullPath = path.join(rootDir, imagePath);
                if (fs.existsSync(fullPath)) {
                    const buffer = fs.readFileSync(fullPath);
                    let ext = path.extname(fullPath).substring(1) || 'png';
                    if (ext === 'jpg') ext = 'jpeg';
                    const base64 = buffer.toString('base64');
                    return `<div style="margin-top: 10px;"><img src="data:image/${ext};base64,${base64}" alt="Screenshot" style="max-height: 200px; max-width: 100%; border: 1px solid #ccc; page-break-inside: avoid;" /></div>`;
                }
            }
        } catch (e) {
            console.error("Failed to embed image", e);
        }
        return '';
    }

    private static renderCodeWithLineNumbersHtml(code: string, startLine: number | undefined, escapeFunc: (str: string) => string, filePath: string | undefined): string {
        if (!code || !code.trim()) return '';
        let cleanCode = code.replace(/^(?:[ \t]*[\r\n])+/, '').trimEnd();
        const lines = cleanCode.split('\n');
        const start = startLine !== undefined ? startLine + 1 : 1;
        const lineNumbersHtml = lines.map((_, i) => `${start + i}`).join('\n');
        const fileExt = filePath ? escapeFunc(filePath.split('.').pop() || '') : '';
        
        return `
            <div style="display: flex; background-color: var(--code-bg); border: 1px solid var(--border-color); border-radius: 4px; overflow: hidden; font-size: 13px;">
                <pre style="margin: 0; padding: 10px 5px 10px 10px; background-color: #f0f0f0; border-right: 1px solid #ccc; text-align: right; color: #999; user-select: none; border-top: none; border-bottom: none; border-left: none;"><code style="padding: 0 !important; margin: 0 !important; display: block; font-family: Consolas, 'Courier New', monospace; line-height: 1.5; background: transparent;">${lineNumbersHtml}</code></pre>
                <pre style="margin: 0; padding: 10px; border: none; overflow-x: auto; flex: 1; background-color: transparent;"><code class="${fileExt}" style="padding: 0 !important; margin: 0 !important; display: block; font-family: Consolas, 'Courier New', monospace; line-height: 1.5; background: transparent;">${escapeFunc(cleanCode)}</code></pre>
            </div>
        `;
    }

    private static generateMeetingHtmlInner(projectName: string, meetingName: string, data: MomData): string {
        const meta = data.metadata;
        const records = data.records;
        
        let html = `
        <div class="meeting-cover no-break" style="background-color: #f6f8fa; border: 1px solid #d0d7de; border-top: 8px solid #0969da; border-radius: 8px; padding: 30px 20px; margin-bottom: 30px; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
            <div style="font-size: 1em; color: #57606a; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 10px;">${I18n.t('report.meetingReport')}</div>
            <h1 style="margin: 0; font-size: 2.8em; color: #24292f;">${this.escapeHtml(getDisplayMeetingName(meetingName))}</h1>
            <div style="margin-top: 15px; font-size: 1.2em; color: #57606a;">${I18n.t('report.project')}: <strong style="color: #24292f;">${this.escapeHtml(projectName)}</strong></div>
        </div>

        <table style="width: 100%; border: none; border-collapse: collapse; margin-bottom: 40px;" class="meeting-section">
            <thead>
                <tr><td style="border: none; padding: 0;">
                    <div class="print-header-footer print-header">${I18n.t('report.project')}: ${this.escapeHtml(projectName)} | ${I18n.t('report.meeting')}: ${this.escapeHtml(getDisplayMeetingName(meetingName))}</div>
                </td></tr>
            </thead>
            <tbody>
                <tr><td style="border: none; padding: 0;">
        `;
        
        // Header & Signature
        html += `
            <div class="meeting-header-container no-break">
                <div class="meeting-meta">
                    <p><strong>${I18n.t('label.date')}:</strong> ${meta.date || 'N/A'}</p>
                    <p><strong>${I18n.t('label.timeMaker')}:</strong> ${meta.time || 'N/A'}</p>
                    <p><strong>${I18n.t('label.participants')}:</strong> ${meta.participants ? meta.participants.join(', ') : 'N/A'}</p>
                    ${meta.referenceDocument ? `<div style="margin-bottom: 10px;"><strong>${I18n.t('label.refDoc')}:</strong><div class="markdown-body" style="margin-top: 5px; padding: 10px; background: #f6f8fa; border-radius: 6px; font-size: 0.95em;">${marked.parse(meta.referenceDocument)}</div></div>` : ''}
                    ${meta.remoteUrl ? `<p><strong>${I18n.t('label.gitRemote')}:</strong> <a href="${this.escapeHtml(meta.remoteUrl)}" style="color: #0366d6; text-decoration: none;">${this.escapeHtml(meta.remoteUrl)}</a></p>` : ''}
                    ${meta.commitId ? `<p><strong>Commit:</strong> ${meta.commitId}</p>` : ''}
                </div>
                <div class="signature-block">
                    <div class="hanko-box">
                        <div class="hanko-title">Check</div>
                        <div class="hanko-stamp"></div>
                    </div>
                    <div class="hanko-box">
                        <div class="hanko-title">Make</div>
                        <div class="hanko-stamp">${this.escapeHtml(meta.makerName || '')}</div>
                    </div>
                </div>
            </div>
        `;

        const totalCount = records.length;
        const resolvedCount = records.filter(r => r.isResolved).length;
        
        if (totalCount > 0) {
            if (resolvedCount === totalCount) {
                html += `
                <div class="summary-statement no-break" style="display: flex; align-items: center; font-size: 1.2em; margin-bottom: 20px; padding: 15px; background-color: #e8f5e9; border: 1px solid #c8e6c9; border-left: 6px solid #4caf50; border-radius: 6px; color: #2e7d32;">
                    <span style="font-size: 1.8em; margin-right: 15px; line-height: 1;">✅</span>
                    <div>
                        <strong style="font-size: 1.2em; display: block; margin-bottom: 4px;">${I18n.t('summary.allOk')}</strong>
                        <span>All <strong>${totalCount}</strong> observation${totalCount > 1 ? 's' : ''} have been successfully resolved.</span>
                    </div>
                </div>
                `;
            } else {
                const pending = totalCount - resolvedCount;
                html += `
                <div class="summary-statement no-break" style="display: flex; align-items: center; font-size: 1.2em; margin-bottom: 20px; padding: 15px; background-color: #fff3e0; border: 1px solid #ffe0b2; border-left: 6px solid #ff9800; border-radius: 6px; color: #e65100;">
                    <span style="font-size: 1.8em; margin-right: 15px; line-height: 1;">⚠️</span>
                    <div>
                        <strong style="font-size: 1.2em; display: block; margin-bottom: 4px;">${I18n.t('summary.attention')}</strong>
                        <span>This MOM contains <strong>${totalCount}</strong> observation${totalCount > 1 ? 's' : ''}, but <strong>${pending}</strong> ${pending > 1 ? 'are' : 'is'} still pending.</span>
                    </div>
                </div>
                `;
            }
        }

        // Records
        if (records.length === 0) {
            html += `<p>${I18n.t('report.noObservation')}</p>`;
        } else {
            records.forEach((r, index) => {
                const statusBadge = r.isResolved 
                    ? `<span class="badge resolved" style="font-size: 14px; font-weight: bold; background-color: #4caf50; color: black;">${I18n.t('status.ok')}</span>` 
                    : `<span class="badge pending">${I18n.t('status.pending')}</span>`;
                
                const getLinesText = (lineStart: number | undefined, codeSnippet: string | undefined) => {
                    if (lineStart === undefined) return '';
                    const start = lineStart + 1;
                    let cleanCode = codeSnippet && codeSnippet.trim() ? codeSnippet.replace(/^(?:[ \t]*[\r\n])+/, '').trimEnd() : '';
                    const count = cleanCode ? cleanCode.split('\n').length : 1;
                    const end = start + count - 1;
                    return start === end ? `(Line ${start})` : `(Lines ${start}-${end})`;
                };
                const linesText = getLinesText(r.lineStart, r.codeSnippet);

                const resolvedStyle = r.isResolved ? 'background-color: #e0e0e0; border-color: #b0b0b0;' : '';
                html += `
                    <div class="observation no-break" style="${resolvedStyle}">
                        <div class="obs-header">
                            <span>#${index + 1} - ${r.filePath} ${linesText}</span>
                            ${statusBadge}
                        </div>
                        <div class="obs-meta">
                            <span><strong>${I18n.t('label.observer')}:</strong> ${r.observer || 'Unassigned'}</span> | 
                            <span><strong>${I18n.t('label.assignee')}:</strong> ${r.assignee || 'Unassigned'}</span>
                        </div>
                        ${(r.codeSnippet && r.codeSnippet.trim()) ? `
                        <div class="code-snippet">
                            <strong>Code Snippet ${linesText}:</strong>
                            ${this.renderCodeWithLineNumbersHtml(r.codeSnippet, r.lineStart, this.escapeHtml, r.filePath)}
                        </div>` : ''}
                        <div class="comment-box">
                            <strong>Review Observation:</strong><br/>
                            ${this.escapeHtml(r.comment || 'No comment provided.')}
                            ${this.renderImageHtml(r.observationImagePath)}
                        </div>
                `;

                if (r.isResolved) {
                    let resolvedIn = '';
                    if (r.resolvedCommitId) resolvedIn += 'Commit ' + r.resolvedCommitId;
                    if (r.resolvedCommitId && r.resolutionVersion) resolvedIn += ' / ';
                    if (r.resolutionVersion) resolvedIn += 'Version ' + r.resolutionVersion;
                    
                    let resolveText = resolvedIn ? `Resolved in: ${resolvedIn}` : 'Resolved';
                    if (r.resolvedDate) resolveText += ` (${r.resolvedDate})`;

                    html += `
                        <div class="comment-box" style="border-left-color: #28a745; margin-top: 15px;">
                            <div style="margin-bottom: 5px; font-size: 0.95em;">
                                <strong>${resolveText}</strong>
                            </div>
                    `;
                    
                    if (r.resolutionComment) {
                        html += `
                            <div>
                                <strong>Resolution Comment:</strong><br/>
                                ${this.escapeHtml(r.resolutionComment)}
                                ${this.renderImageHtml(r.resolutionImagePath)}
                            </div>
                        `;
                    }
                    html += `</div>`;
                }

                if (r.isResolved && r.codeSnippetAfter && r.codeSnippetAfter.trim()) {
                    html += `
                        <div class="code-snippet" style="margin-top: 15px;">
                            <strong>Code After Resolution:</strong>
                            ${this.renderCodeWithLineNumbersHtml(r.codeSnippetAfter, undefined, this.escapeHtml, r.filePath)}
                        </div>
                    `;
                }
                
                html += `</div>`;
            });
        }
        
        html += `
                </td></tr>
            </tbody>
            <tfoot>
                <tr><td style="border: none; padding: 0;">
                    <div class="print-header-footer print-footer">Project: ${this.escapeHtml(projectName)} | Meeting: ${this.escapeHtml(getDisplayMeetingName(meetingName))}</div>
                </td></tr>
            </tfoot>
        </table>
        `;
        return html;
    }

    public static generateMeetingHtml(projectName: string, meetingName: string, data: MomData): string {
        return `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8">
                <title>${getDisplayMeetingName(meetingName)}</title>
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/styles/github.min.css">
                <script src="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/highlight.min.js"></script>
                <script>hljs.highlightAll();</script>
                ${this.getHtmlStyle()}
            </head>
            <body>
                ${this.generateMeetingHtmlInner(projectName, meetingName, data)}
            </body>
            </html>
        `;
    }

    public static generateCombinedHtml(projectName: string, meetings: {name: string, data: MomData}[]): string {
        let bodyContent = '';
        meetings.forEach((m, i) => {
            if (i > 0) {
                bodyContent += `<div class="page-break"></div>`;
            }
            bodyContent += this.generateMeetingHtmlInner(projectName, m.name, m.data);
        });

        return `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8">
                <title>${projectName} - All Meetings</title>
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/styles/github.min.css">
                <script src="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/highlight.min.js"></script>
                <script>hljs.highlightAll();</script>
                ${this.getHtmlStyle()}
            </head>
            <body>
                ${bodyContent}
            </body>
            </html>
        `;
    }

    private static escapeHtml(unsafe: string): string {
        if (!unsafe) return '';
        return unsafe
             .replace(/&/g, "&amp;")
             .replace(/</g, "&lt;")
             .replace(/>/g, "&gt;")
             .replace(/"/g, "&quot;")
             .replace(/'/g, "&#039;");
    }

    public static async getExportDirectory(projectName: string): Promise<string | undefined> {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders) {
            vscode.window.showErrorMessage('No workspace open to save export.');
            return undefined;
        }

        const rootPath = workspaceFolders[0].uri.fsPath;
        const now = new Date();
        const timestamp = now.getFullYear().toString() + 
            (now.getMonth() + 1).toString().padStart(2, '0') + 
            now.getDate().toString().padStart(2, '0') + '_' +
            now.getHours().toString().padStart(2, '0') + 
            now.getMinutes().toString().padStart(2, '0') + 
            now.getSeconds().toString().padStart(2, '0');
        
        const exportDirName = `${projectName}_${timestamp}`;
        const basePath = path.join(rootPath, 'MOM_Exports');
        const exportPath = path.join(basePath, exportDirName);

        try {
            if (!fs.existsSync(basePath)) {
                fs.mkdirSync(basePath, { recursive: true });
            }
            if (!fs.existsSync(exportPath)) {
                fs.mkdirSync(exportPath, { recursive: true });
            }
            return exportPath;
        } catch (e: any) {
            vscode.window.showErrorMessage('Failed to create export directory: ' + e.message);
            return undefined;
        }
    }
}
