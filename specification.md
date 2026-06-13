# Code Review MOM Specification

## Overview
A comprehensive VS Code extension to seamlessly record, track, and resolve Code Review Minutes of Meeting (MOM).

## Core Concepts
* **Projects**: Groupings of code review sessions, typically aligned with workspace folders.
* **Meetings**: Individual code review sessions within a project.
* **Observations (Records)**: Specific comments or issues raised during a meeting, associated with code snippets.

## Features

### 1. Advanced Sidebar Integration (Tree View)
* **Hierarchy**: Displays a hierarchical tree view of `Projects > Meetings > Observations`.
* **Meeting Statistics**: Shows `(resolved count / total count)` for observations alongside the meeting name.
* **Meeting Management**: Context menu actions to rename and delete meetings directly from the sidebar.
* **Quick Navigation**: Clicking an observation node instantly opens the file and jumps to the exact line number. Clicking a meeting opens its detailed Webview.

### 2. Contextual Observation Capture
* **Editor Integration**: Right-click on any selected block of code in the editor and choose "Add Code Ref to MOM".
* **Automatic Context**: Automatically captures File Path, Line Numbers, and the selected Code Snippet.
* **Validation Check**: Prevents adding observations unless a target "Commit for Review" or "Version for Review" has been defined in the meeting metadata.

### 3. Feature-Rich Webview Dashboard
* **Meeting Metadata Section**:
    * Meeting Date and Time bounds.
    * **Participant Management**: Dynamic input with history-based suggestions and chip-style layout.
    * **Review Scope**: Fields for `Git Remote`, `Base Commit`, `Commit for Review`, `Base Software Version`, and `Version for Review`.
* **Observation Grid**:
    * **Inline Editing**: Double-click functionality to edit observations, assignees, and observers directly inside the Webview.
    * **Auto-Capitalization**: Participant names are automatically formatted.
    * **Real-time Auto-save**: Metadata and record updates are automatically persisted.
* **"No Observation" Flow**: A quick action button to generate an automatic "No Observation" record, immediately resolving the commit/version as clean.

### 4. Robust Resolution Workflow
* **Mark as Resolved**: Each observation features an inline resolution block.
* **Flexible Resolution Target**: Observations can be resolved against a specific `Commit ID` or a `Version Resolved`.
* **Commit Verification**: Live validation against the local Git repository ensures the provided Commit ID actually exists. Features a `⏬ Fill HEAD` button to quickly insert the current commit.
* **Resolution Notes**: Optional text fields to detail "How it was fixed" and paste an "After" code snippet.
* **Reopen**: Resolved issues can be effortlessly reopened.

### 5. Storage and Persistence
* **JSON File Backing**: Data is persistently stored as JSON files inside the `.vscode/code_review_mom/<ProjectName>/` directory of the workspace.
* **File Portability**: Easily verifiable and shareable through version control.

## Future Enhancements
* Export MOM data to PDF.
* Export MOM data to Excel.
