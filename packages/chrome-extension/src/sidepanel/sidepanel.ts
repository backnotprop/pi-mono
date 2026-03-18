/**
 * Side panel UI for the pi GitHub Chrome extension.
 *
 * Connects to the service worker via chrome.runtime.connect("sidepanel"),
 * which in turn bridges to the native messaging host and pi agent.
 */

import "./sidepanel.css";
import type { ExtensionMessage, HostMessage, RepoInfo } from "../shared/types.js";

// ============================================================================
// DOM refs
// ============================================================================

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const repoNameEl = $("repo-name");
const statusDot = $("status-dot");
const statusText = $("status-text");
const messagesEl = $("messages");
const promptInput = $<HTMLTextAreaElement>("prompt-input");
const btnConnect = $<HTMLButtonElement>("btn-connect");
const btnDisconnect = $<HTMLButtonElement>("btn-disconnect");
const btnSend = $<HTMLButtonElement>("btn-send");
const btnAbort = $<HTMLButtonElement>("btn-abort");

// ============================================================================
// State
// ============================================================================

let port: chrome.runtime.Port | null = null;
let currentRepo: RepoInfo | null = null;
let isStreaming = false;
let currentAssistantEl: HTMLElement | null = null;
let currentAssistantContent = "";

// ============================================================================
// Service worker connection
// ============================================================================

function connect(): void {
  port = chrome.runtime.connect({ name: "sidepanel" });

  port.onMessage.addListener((msg: HostMessage) => {
    handleHostMessage(msg);
  });

  port.onDisconnect.addListener(() => {
    port = null;
    setStatus("error", "Disconnected from background");
  });
}

function send(msg: ExtensionMessage): void {
  port?.postMessage(msg);
}

// ============================================================================
// Repo detection
// ============================================================================

async function detectCurrentRepo(): Promise<void> {
  try {
    const response = await chrome.runtime.sendMessage({ type: "get_current_repo" });
    if (response?.repo) {
      currentRepo = response.repo;
      repoNameEl.textContent = `${currentRepo.owner}/${currentRepo.name}`;
      btnConnect.disabled = false;
    }
  } catch {
    // Service worker may not be ready yet
  }
}

// Listen for repo changes from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "repo_detected" && msg.repo) {
    currentRepo = msg.repo;
    repoNameEl.textContent = `${currentRepo.owner}/${currentRepo.name}`;
    btnConnect.disabled = false;
  }
});

// ============================================================================
// Message handling from native host
// ============================================================================

function handleHostMessage(msg: HostMessage): void {
  switch (msg.type) {
    case "status":
      handleStatusUpdate(msg);
      break;

    case "agent_event":
      handleAgentEvent(msg.event);
      break;

    case "response":
      // Command responses — mostly handled implicitly via events
      break;

    case "error":
      addSystemMessage(`Error: ${msg.message}`);
      break;
  }
}

function handleStatusUpdate(msg: Extract<HostMessage, { type: "status" }>): void {
  setStatus(msg.status, msg.detail);

  switch (msg.status) {
    case "cloning":
      addSystemMessage(msg.detail ?? "Cloning repository...");
      break;
    case "clone_complete":
      addSystemMessage("Repository cloned. Starting agent...");
      break;
    case "ready":
      setInputEnabled(true);
      addSystemMessage("Agent ready. Ask anything about this codebase.");
      break;
    case "error":
      setInputEnabled(false);
      break;
  }
}

// ============================================================================
// Agent event rendering
// ============================================================================

function handleAgentEvent(event: any): void {
  switch (event.type) {
    case "agent_start":
      isStreaming = true;
      btnSend.style.display = "none";
      btnAbort.style.display = "";
      break;

    case "agent_end":
      isStreaming = false;
      currentAssistantEl = null;
      currentAssistantContent = "";
      btnSend.style.display = "";
      btnAbort.style.display = "none";
      setStatus("ready");
      break;

    case "message_start":
      if (event.message?.role === "assistant") {
        currentAssistantEl = addAssistantMessage("");
        currentAssistantContent = "";
      }
      break;

    case "message_update":
      if (event.message?.role === "assistant" && currentAssistantEl) {
        const text = extractText(event.message);
        if (text !== currentAssistantContent) {
          currentAssistantContent = text;
          const contentEl = currentAssistantEl.querySelector(".content");
          if (contentEl) {
            contentEl.innerHTML = renderMarkdown(text);
          }
          scrollToBottom();
        }
      }
      break;

    case "message_end":
      if (event.message?.role === "assistant" && currentAssistantEl) {
        const text = extractText(event.message);
        const contentEl = currentAssistantEl.querySelector(".content");
        if (contentEl) {
          contentEl.innerHTML = renderMarkdown(text);
        }
        currentAssistantEl = null;
        currentAssistantContent = "";
        scrollToBottom();
      }
      break;

    case "tool_execution_start":
      addToolBlock(event.tool, event.input, null);
      break;

    case "tool_execution_end":
      updateToolBlock(event.tool, event.result);
      break;

    case "turn_start":
      setStatus("streaming", "Thinking...");
      break;

    case "turn_end":
      break;
  }
}

function extractText(message: any): string {
  if (!message?.content) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("");
  }
  return "";
}

// ============================================================================
// UI helpers
// ============================================================================

function setStatus(status: string, detail?: string): void {
  statusDot.className = `status-dot ${status}`;
  if (detail) {
    statusText.textContent = detail;
  } else {
    const labels: Record<string, string> = {
      idle: "Ready to connect",
      cloning: "Cloning...",
      clone_complete: "Clone complete",
      agent_starting: "Starting agent...",
      ready: "Connected",
      streaming: "Thinking...",
      error: "Error",
    };
    statusText.textContent = labels[status] ?? status;
  }
}

function setInputEnabled(enabled: boolean): void {
  promptInput.disabled = !enabled;
  btnSend.disabled = !enabled;
}

function addUserMessage(text: string): void {
  const el = document.createElement("div");
  el.className = "message user";
  el.textContent = text;
  messagesEl.appendChild(el);
  scrollToBottom();
}

function addAssistantMessage(text: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "message assistant";
  el.innerHTML = `<div class="content">${renderMarkdown(text)}</div>`;
  messagesEl.appendChild(el);
  scrollToBottom();
  return el;
}

function addSystemMessage(text: string): void {
  const el = document.createElement("div");
  el.className = "message system";
  el.textContent = text;
  messagesEl.appendChild(el);
  scrollToBottom();
}

function addToolBlock(toolName: string, input: any, result: any): void {
  const el = document.createElement("div");
  el.className = "tool-block";
  el.dataset.tool = toolName;

  let inputStr = "";
  if (input) {
    if (typeof input === "string") inputStr = input;
    else if (input.command) inputStr = input.command;
    else if (input.path) inputStr = input.path;
    else if (input.pattern) inputStr = `${input.pattern} ${input.path ?? ""}`.trim();
    else inputStr = JSON.stringify(input, null, 2);
  }

  el.innerHTML = `
    <div class="tool-name">${escapeHtml(toolName)}</div>
    ${inputStr ? `<div class="tool-input">${escapeHtml(truncate(inputStr, 200))}</div>` : ""}
    ${result ? `<div class="tool-result">${escapeHtml(truncate(String(result), 500))}</div>` : ""}
  `;

  messagesEl.appendChild(el);
  scrollToBottom();
}

function updateToolBlock(toolName: string, result: any): void {
  // Find the last tool block with this name that doesn't have a result
  const blocks = messagesEl.querySelectorAll(`.tool-block[data-tool="${toolName}"]`);
  const block = blocks[blocks.length - 1];
  if (!block) return;

  let existingResult = block.querySelector(".tool-result");
  const resultStr = typeof result === "string" ? result : JSON.stringify(result, null, 2);

  if (existingResult) {
    existingResult.textContent = truncate(resultStr, 500);
  } else {
    existingResult = document.createElement("div");
    existingResult.className = "tool-result";
    existingResult.textContent = truncate(resultStr, 500);
    block.appendChild(existingResult);
  }
  scrollToBottom();
}

function scrollToBottom(): void {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function escapeHtml(str: string): string {
  const el = document.createElement("span");
  el.textContent = str;
  return el.innerHTML;
}

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "…" : str;
}

/** Minimal markdown rendering: code blocks, inline code, bold, italic */
function renderMarkdown(text: string): string {
  if (!text) return "";

  let html = escapeHtml(text);

  // Code blocks: ```lang\n...\n```
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_m, _lang, code) => {
    return `<pre><code>${code}</code></pre>`;
  });

  // Inline code: `...`
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Bold: **...**
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // Italic: *...*
  html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

  // Line breaks
  html = html.replace(/\n/g, "<br>");

  return html;
}

// ============================================================================
// Event handlers
// ============================================================================

btnConnect.addEventListener("click", () => {
  if (!currentRepo) return;
  addSystemMessage(`Connecting to ${currentRepo.owner}/${currentRepo.name}...`);
  send({ type: "connect", repo: currentRepo });
  btnConnect.style.display = "none";
  btnDisconnect.style.display = "";
});

btnDisconnect.addEventListener("click", () => {
  send({ type: "disconnect" });
  setInputEnabled(false);
  btnConnect.style.display = "";
  btnDisconnect.style.display = "none";
  addSystemMessage("Disconnected.");
});

btnSend.addEventListener("click", () => {
  sendPrompt();
});

btnAbort.addEventListener("click", () => {
  send({ type: "abort" });
});

promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendPrompt();
  }
});

function sendPrompt(): void {
  const text = promptInput.value.trim();
  if (!text || isStreaming) return;

  addUserMessage(text);
  send({ type: "prompt", message: text });
  promptInput.value = "";
}

// ============================================================================
// Init
// ============================================================================

connect();
detectCurrentRepo();
