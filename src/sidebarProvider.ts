import * as vscode from 'vscode';

export class SidebarProvider implements vscode.WebviewViewProvider {
    constructor(private readonly _extensionUri: vscode.Uri) {}

    public resolveWebviewView(webviewView: vscode.WebviewView) {
        webviewView.webview.options = { enableScripts: true };

        webviewView.webview.html = `<!DOCTYPE html>
            <html lang="en">
            <head>
                <style>
                    body { display: flex; flex-direction: column; padding: 20px; align-items: center; justify-content: center; height: 100vh; box-sizing: border-box; font-family: var(--vscode-font-family); }
                    button { padding: 10px 20px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; cursor: pointer; border-radius: 2px; font-size: 14px; width: 100%; text-align: center; }
                    button:hover { background: var(--vscode-button-hoverBackground); }
                </style>
            </head>
            <body>
                <button onclick="openMom()">Open MOM Dashboard</button>
                <script>
                    const vscode = acquireVsCodeApi();
                    function openMom() {
                        vscode.postMessage({ command: 'openMom' });
                    }
                </script>
            </body>
            </html>`;

        webviewView.webview.onDidReceiveMessage(message => {
            if (message.command === 'openMom') {
                vscode.commands.executeCommand('codeReviewMom.openMom');
            }
        });
    }
}
