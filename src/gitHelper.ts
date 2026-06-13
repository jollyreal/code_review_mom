import { exec } from 'child_process';

export function getCurrentCommitId(workspaceRoot: string): Promise<string> {
    return new Promise((resolve, reject) => {
        exec('git rev-parse HEAD', { cwd: workspaceRoot }, (error, stdout, stderr) => {
            if (error) {
                console.warn(`Failed to get commit ID: ${error.message}`);
                return resolve('unknown-commit');
            }
            resolve(stdout.trim());
        });
    });
}

export function getGitRemoteUrl(workspaceRoot: string): Promise<string> {
    return new Promise((resolve) => {
        exec('git config --get remote.origin.url', { cwd: workspaceRoot }, (error, stdout) => {
            if (error || !stdout.trim()) {
                return resolve(''); // return empty if missing or error
            }
            resolve(stdout.trim());
        });
    });
}
