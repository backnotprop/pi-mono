#!/usr/bin/env node
/**
 * Chrome Native Messaging Host for pi coding agent.
 *
 * This process is spawned by Chrome when the extension connects via native messaging.
 * It bridges between Chrome's native messaging protocol (length-prefixed JSON on
 * stdin/stdout) and the pi coding agent's RPC mode (JSONL on stdin/stdout).
 *
 * Flow:
 *   1. Extension sends { type: "connect", repo: { owner, name, cloneUrl } }
 *   2. Host clones the repo (if not cached) into ~/.pi/github-repos/<owner>/<name>
 *   3. Host spawns `pi --mode rpc` with cwd set to the cloned repo
 *   4. Extension sends prompts, host relays to agent and streams events back
 */

import { execSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionMessage, HostMessage, RepoInfo } from "../src/shared/types.js";

// ============================================================================
// Native messaging I/O helpers
// Chrome native messaging uses length-prefixed (4-byte LE uint32) JSON messages
// ============================================================================

function sendMessage(msg: HostMessage): void {
  const json = JSON.stringify(msg);
  const buf = Buffer.from(json, "utf-8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(buf.length, 0);
  process.stdout.write(header);
  process.stdout.write(buf);
}

function readMessages(callback: (msg: ExtensionMessage) => void): void {
  let buffer = Buffer.alloc(0);

  process.stdin.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 4) {
      const msgLen = buffer.readUInt32LE(0);
      if (buffer.length < 4 + msgLen) break;

      const json = buffer.subarray(4, 4 + msgLen).toString("utf-8");
      buffer = buffer.subarray(4 + msgLen);

      try {
        callback(JSON.parse(json));
      } catch (err) {
        sendMessage({ type: "error", message: `Invalid message: ${err}` });
      }
    }
  });

  process.stdin.on("end", () => {
    cleanup();
    process.exit(0);
  });
}

// ============================================================================
// Agent process management
// ============================================================================

let agentProcess: ChildProcess | null = null;
let agentStdoutBuffer = "";

function cleanup(): void {
  if (agentProcess) {
    agentProcess.kill("SIGTERM");
    setTimeout(() => agentProcess?.kill("SIGKILL"), 2000);
    agentProcess = null;
  }
}

process.on("SIGTERM", () => { cleanup(); process.exit(0); });
process.on("SIGINT", () => { cleanup(); process.exit(0); });

// ============================================================================
// Repo management
// ============================================================================

const SANDBOX_BASE = join(homedir(), ".pi", "github-repos");

function getRepoDir(repo: RepoInfo): string {
  return join(SANDBOX_BASE, repo.owner, repo.name);
}

function ensureRepo(repo: RepoInfo): string {
  const repoDir = getRepoDir(repo);

  if (existsSync(join(repoDir, ".git"))) {
    // Already cloned — pull latest
    sendMessage({ type: "status", status: "cloning", detail: "Updating existing clone..." });
    try {
      execSync("git fetch origin", { cwd: repoDir, timeout: 60_000, stdio: "pipe" });
      if (repo.ref) {
        execSync(`git checkout ${repo.ref}`, { cwd: repoDir, timeout: 30_000, stdio: "pipe" });
        execSync(`git pull origin ${repo.ref}`, { cwd: repoDir, timeout: 60_000, stdio: "pipe" });
      }
    } catch {
      // Non-fatal — we still have the cached clone
    }
  } else {
    // Fresh clone
    sendMessage({ type: "status", status: "cloning", detail: `Cloning ${repo.owner}/${repo.name}...` });
    mkdirSync(join(SANDBOX_BASE, repo.owner), { recursive: true });

    const cloneArgs = ["clone", "--depth", "1"];
    if (repo.ref) {
      cloneArgs.push("--branch", repo.ref);
    }
    cloneArgs.push(repo.cloneUrl, repoDir);

    execSync(`git ${cloneArgs.join(" ")}`, { timeout: 120_000, stdio: "pipe" });
  }

  sendMessage({ type: "status", status: "clone_complete" });
  return repoDir;
}

// ============================================================================
// Agent lifecycle
// ============================================================================

function findCliPath(): string {
  // Look for pi CLI in common locations
  const candidates = [
    join(homedir(), ".pi", "node_modules", "@mariozechner", "pi-coding-agent", "dist", "cli.js"),
    join(__dirname, "..", "..", "coding-agent", "dist", "cli.js"),
  ];

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }

  // Fallback: assume `pi` is on PATH and use it directly
  try {
    const piPath = execSync("which pi", { encoding: "utf-8" }).trim();
    return piPath;
  } catch {
    throw new Error("Cannot find pi CLI. Install @mariozechner/pi-coding-agent or ensure 'pi' is on PATH.");
  }
}

function startAgent(repoDir: string): void {
  if (agentProcess) {
    agentProcess.kill("SIGTERM");
    agentProcess = null;
  }

  sendMessage({ type: "status", status: "agent_starting" });

  const cliPath = findCliPath();
  const isPiScript = cliPath.endsWith(".js");

  const proc = isPiScript
    ? spawn("node", [cliPath, "--mode", "rpc", "--no-session", "--tools", "read,bash,grep,find,ls"], {
        cwd: repoDir,
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"],
      })
    : spawn(cliPath, ["--mode", "rpc", "--no-session", "--tools", "read,bash,grep,find,ls"], {
        cwd: repoDir,
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"],
      });

  agentProcess = proc;
  agentStdoutBuffer = "";

  proc.stdout!.on("data", (chunk: Buffer) => {
    agentStdoutBuffer += chunk.toString("utf-8");
    const lines = agentStdoutBuffer.split("\n");
    // Keep the last incomplete line in the buffer
    agentStdoutBuffer = lines.pop()!;

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const data = JSON.parse(line);
        if (data.type === "response") {
          sendMessage({ type: "response", command: data.command, success: data.success, data: data.data, error: data.error });
        } else {
          sendMessage({ type: "agent_event", event: data });
        }
      } catch {
        // Skip non-JSON output
      }
    }
  });

  proc.stderr!.on("data", (chunk: Buffer) => {
    // Log to native messaging for debugging, but don't crash
    const text = chunk.toString("utf-8").trim();
    if (text) {
      sendMessage({ type: "error", message: `[agent stderr] ${text}` });
    }
  });

  proc.on("exit", (code) => {
    agentProcess = null;
    sendMessage({ type: "status", status: "idle", detail: `Agent exited with code ${code}` });
  });

  // Give the agent a moment to start, then mark ready
  setTimeout(() => {
    if (agentProcess && agentProcess.exitCode === null) {
      sendMessage({ type: "status", status: "ready" });
    }
  }, 500);
}

function sendToAgent(rpcCommand: Record<string, unknown>): void {
  if (!agentProcess?.stdin) {
    sendMessage({ type: "error", message: "Agent not running" });
    return;
  }
  agentProcess.stdin.write(JSON.stringify(rpcCommand) + "\n");
}

let commandId = 0;

// ============================================================================
// Message handler
// ============================================================================

function handleMessage(msg: ExtensionMessage): void {
  switch (msg.type) {
    case "connect": {
      try {
        const repoDir = ensureRepo(msg.repo);
        startAgent(repoDir);
      } catch (err: any) {
        sendMessage({ type: "error", message: err.message ?? String(err) });
        sendMessage({ type: "status", status: "error", detail: err.message });
      }
      break;
    }

    case "disconnect": {
      cleanup();
      sendMessage({ type: "status", status: "idle" });
      break;
    }

    case "prompt": {
      sendToAgent({ id: `ext_${++commandId}`, type: "prompt", message: msg.message });
      break;
    }

    case "abort": {
      sendToAgent({ id: `ext_${++commandId}`, type: "abort" });
      break;
    }

    case "get_state": {
      sendToAgent({ id: `ext_${++commandId}`, type: "get_state" });
      break;
    }

    case "set_model": {
      sendToAgent({ id: `ext_${++commandId}`, type: "set_model", provider: msg.provider, modelId: msg.modelId });
      break;
    }

    case "compact": {
      sendToAgent({ id: `ext_${++commandId}`, type: "compact" });
      break;
    }

    default: {
      sendMessage({ type: "error", message: `Unknown message type: ${(msg as any).type}` });
    }
  }
}

// ============================================================================
// Main
// ============================================================================

readMessages(handleMessage);
