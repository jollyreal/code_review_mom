# Code Review MOM

A comprehensive VS Code extension to seamlessly record, track, and resolve Code Review Minutes of Meeting (MOM) directly within your editor.

## Features

### 1. Advanced Sidebar Integration (Tree View)
* **Hierarchy**: Displays a hierarchical tree view of `Projects > Meetings > Observations`.
* **Meeting Statistics**: Shows `(resolved count / total count)` for observations alongside the meeting name.
* **Meeting Management**: Context menu actions to rename and delete meetings directly from the sidebar.
* **Quick Navigation**: Clicking an observation node instantly opens the file and jumps to the exact line number. Clicking a meeting opens its detailed Webview.

### 2. Contextual Observation Capture
* **Editor Integration**: Right-click on any selected block of code in the editor and choose "Add to Code Review MOM".
* **Automatic Context**: Automatically captures File Path, Line Numbers, and the selected Code Snippet.
* **Validation Check**: Prevents adding observations unless a target "Commit for Review" or "Version for Review" has been defined in the meeting metadata.

### 3. Feature-Rich Webview Dashboard
* **Meeting Metadata**: Date, time, review scope, and participants management.
* **Observation Grid**:
  * **Inline Editing**: Edit observations, assignees, and observers directly inside the Webview.
  * **Real-time Auto-save**: Metadata and record updates are automatically persisted.
  * **Line Numbers & Code Reference**: Code references are shown with side-by-side line numbers, perfectly aligned.
  * **Support for Images**: Paste images (via `Ctrl+V`) directly into the observation editor.
* **"No Observation" Flow**: A quick action button to generate an automatic "No Observation" record, immediately resolving the commit/version as clean.

### 4. Robust Resolution Workflow
* **Mark as Resolved**: Each observation features an inline resolution block.
* **Commit Verification**: Live validation against the local Git repository ensures the provided Commit ID actually exists. Features a `Fill HEAD` button to quickly insert the current commit.
* **Reopen**: Resolved issues can be effortlessly reopened.

### 5. Storage and Export
* **JSON File Backing**: Data is persistently stored as JSON files inside the `.vscode/code_review_mom/` directory of the workspace.
* **Exporting**: Export your meeting minutes to a clean, well-formatted HTML report, complete with line numbers, syntax highlighting, and Git remote links.

## How to Use

1. Open your project folder in VS Code.
2. Open the **Code Review MOM** view from the activity bar.
3. Click the `+` button on the sidebar to add a new Project/Meeting.
4. Select code in any editor, right-click, and select **Add to Code Review MOM**.
5. Fill in details and track them to resolution!

## Extension Settings

* `codeReviewMom.defaultParticipants`: Default participants for new MOMs, separated by commas (e.g., `Alice, Bob`).
