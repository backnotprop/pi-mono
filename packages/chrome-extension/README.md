# Pi Chrome Extension — Chat with GitHub Repos

A Chrome extension that lets you chat with any GitHub repository using the pi coding agent. When you visit a repo on GitHub, open the side panel to ask questions about the codebase. The agent clones the repo locally and uses tools (read, grep, find, bash) to explore and answer.

## Architecture

```
Chrome Side Panel (chat UI)
    ↕ chrome.runtime.connect("sidepanel")
Service Worker (background)
    ↕ chrome.runtime.connectNative()
Native Messaging Host (Node.js)
    ↕ stdin/stdout JSONL
Pi Agent (--mode rpc --tools read,bash,grep,find,ls)
    ↕ local filesystem
~/.pi/github-repos/<owner>/<repo>/
```

## Setup

### 1. Build the extension

```bash
cd packages/chrome-extension
npm install
npm run build
```

### 2. Build the native messaging host

```bash
npm run build:host
```

### 3. Register the native messaging host

```bash
./native-host/install.sh
```

After loading the extension in Chrome, get the extension ID from `chrome://extensions` and re-run:

```bash
./native-host/install.sh <extension-id>
```

### 4. Load in Chrome

1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select the `dist/` folder

### 5. Prerequisites

- Node.js >= 20
- `pi` CLI installed (`@mariozechner/pi-coding-agent`)
- Git (for cloning repos)
- An API key configured in `~/.pi/auth.json`

## Usage

1. Navigate to any GitHub repository
2. Click the extension icon or open the side panel
3. Click "Connect" — the agent will clone the repo to `~/.pi/github-repos/<owner>/<repo>`
4. Ask questions about the codebase

## How it works

- **Content script** detects the GitHub repo from the URL and page metadata
- **Service worker** manages the native messaging connection
- **Native host** clones the repo (shallow, cached) and spawns the pi agent in RPC mode
- **Pi agent** uses read-only tools + bash to search through and answer questions about the code
- The agent uses `--tools read,bash,grep,find,ls` — it can read files and run search commands but won't modify the repo
