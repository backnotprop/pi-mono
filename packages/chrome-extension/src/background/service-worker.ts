/**
 * Chrome extension service worker (background script).
 *
 * Manages the native messaging connection to the pi agent host.
 * Routes messages between the side panel UI and the native host.
 */

import type { ExtensionMessage, HostMessage, RepoInfo } from "../shared/types.js";

const NATIVE_HOST_NAME = "com.mariozechner.pi_github";

let nativePort: chrome.runtime.Port | null = null;
let currentRepo: RepoInfo | null = null;
let sidePanelPorts: Set<chrome.runtime.Port> = new Set();

// ============================================================================
// Native messaging connection
// ============================================================================

function connectToHost(): chrome.runtime.Port {
  if (nativePort) return nativePort;

  const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);

  port.onMessage.addListener((msg: HostMessage) => {
    // Relay all host messages to the side panel
    for (const sp of sidePanelPorts) {
      sp.postMessage(msg);
    }
  });

  port.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError?.message;
    nativePort = null;
    currentRepo = null;

    for (const sp of sidePanelPorts) {
      sp.postMessage({
        type: "status",
        status: "error",
        detail: error ?? "Native host disconnected",
      } satisfies HostMessage);
    }
  });

  nativePort = port;
  return port;
}

function sendToHost(msg: ExtensionMessage): void {
  const port = connectToHost();
  port.postMessage(msg);
}

// ============================================================================
// Side panel communication
// ============================================================================

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "sidepanel") return;

  sidePanelPorts.add(port);

  // If already connected to a repo, send the current status
  if (currentRepo) {
    port.postMessage({
      type: "status",
      status: nativePort ? "ready" : "idle",
      detail: `${currentRepo.owner}/${currentRepo.name}`,
    } satisfies HostMessage);
  }

  port.onMessage.addListener((msg: ExtensionMessage) => {
    if (msg.type === "connect") {
      currentRepo = msg.repo;
    }
    sendToHost(msg);
  });

  port.onDisconnect.addListener(() => {
    sidePanelPorts.delete(port);
  });
});

// ============================================================================
// Content script → service worker: repo detection
// ============================================================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "repo_detected") {
    currentRepo = message.repo as RepoInfo;
    // Notify side panels about the detected repo
    for (const sp of sidePanelPorts) {
      sp.postMessage({
        type: "status",
        status: "idle",
        detail: `Detected: ${currentRepo.owner}/${currentRepo.name}`,
      } satisfies HostMessage);
    }
    sendResponse({ ok: true });
  }

  if (message.type === "get_current_repo") {
    sendResponse({ repo: currentRepo });
  }

  return false;
});

// ============================================================================
// Side panel behavior: open on GitHub
// ============================================================================

// Enable the side panel on github.com tabs
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab.url) return;

  try {
    if (tab.url.startsWith("https://github.com/")) {
      await chrome.sidePanel.setOptions({
        tabId,
        path: "src/sidepanel/sidepanel.html",
        enabled: true,
      });
    } else {
      await chrome.sidePanel.setOptions({
        tabId,
        enabled: false,
      });
    }
  } catch {
    // Side panel API may not be available in all Chrome versions
  }
});

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id) {
    await chrome.sidePanel.open({ tabId: tab.id });
  }
});
