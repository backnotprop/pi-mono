/**
 * Shared types for communication between the Chrome extension and the native messaging host.
 *
 * The native host spawns the pi agent in RPC mode and bridges messages
 * between Chrome's native messaging protocol and the agent's JSONL stdin/stdout.
 */

// ============================================================================
// Extension → Native Host messages
// ============================================================================

export type ExtensionMessage =
  | { type: "connect"; repo: RepoInfo }
  | { type: "disconnect" }
  | { type: "prompt"; message: string }
  | { type: "abort" }
  | { type: "get_state" }
  | { type: "set_model"; provider: string; modelId: string }
  | { type: "compact" };

// ============================================================================
// Native Host → Extension messages
// ============================================================================

export type HostMessage =
  | { type: "status"; status: HostStatus; detail?: string }
  | { type: "agent_event"; event: any }
  | { type: "response"; command: string; success: boolean; data?: any; error?: string }
  | { type: "error"; message: string };

export type HostStatus =
  | "idle"
  | "cloning"
  | "clone_complete"
  | "agent_starting"
  | "ready"
  | "streaming"
  | "error";

// ============================================================================
// GitHub repo info extracted from the page
// ============================================================================

export interface RepoInfo {
  owner: string;
  name: string;
  /** Full clone URL, e.g. https://github.com/owner/repo.git */
  cloneUrl: string;
  /** Current branch or ref visible on the page */
  ref?: string;
  /** Sub-path within the repo if browsing a file/directory */
  path?: string;
}

// ============================================================================
// Storage keys
// ============================================================================

export const STORAGE_KEYS = {
  PROVIDER: "pi_provider",
  MODEL: "pi_model",
  SANDBOX_DIR: "pi_sandbox_dir",
} as const;
