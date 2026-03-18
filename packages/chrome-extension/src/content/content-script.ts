/**
 * Content script injected on github.com pages.
 *
 * Extracts repository information from the page and notifies the service worker.
 * Also injects a small floating button to open the side panel.
 */

import type { RepoInfo } from "../shared/types.js";

// ============================================================================
// Repo detection
// ============================================================================

function detectRepo(): RepoInfo | null {
  // Parse owner/name from the URL path
  const match = window.location.pathname.match(/^\/([^/]+)\/([^/]+)/);
  if (!match) return null;

  const [, owner, name] = match;

  // Skip non-repo GitHub pages
  const nonRepoPages = [
    "settings", "notifications", "marketplace", "explore",
    "topics", "trending", "collections", "sponsors",
    "login", "signup", "join", "organizations", "orgs",
  ];
  if (nonRepoPages.includes(owner)) return null;

  // Clean repo name (remove .git suffix, query params)
  const cleanName = name.replace(/\.git$/, "").split("?")[0].split("#")[0];

  // Detect current branch/ref
  let ref: string | undefined;
  const branchSelector = document.querySelector<HTMLElement>(
    "[data-hotkey='w'] span, .branch-name, #branch-select-menu summary span"
  );
  if (branchSelector?.textContent) {
    ref = branchSelector.textContent.trim();
  }

  // Detect sub-path (e.g., /blob/main/src/foo.ts → src/foo.ts)
  let path: string | undefined;
  const pathMatch = window.location.pathname.match(
    /^\/[^/]+\/[^/]+\/(?:blob|tree)\/[^/]+\/(.+)/
  );
  if (pathMatch) {
    path = pathMatch[1];
  }

  return {
    owner,
    name: cleanName,
    cloneUrl: `https://github.com/${owner}/${cleanName}.git`,
    ref,
    path,
  };
}

// ============================================================================
// Notify service worker
// ============================================================================

function notifyRepoDetected(): void {
  const repo = detectRepo();
  if (repo) {
    chrome.runtime.sendMessage({ type: "repo_detected", repo });
  }
}

// Run on load
notifyRepoDetected();

// Re-detect on SPA navigation (GitHub uses turbo/pjax)
const observer = new MutationObserver(() => {
  notifyRepoDetected();
});

// Observe the turbo-frame or main content area for navigation changes
const target = document.querySelector("turbo-frame#repo-content-turbo-frame") ?? document.body;
observer.observe(target, { childList: true, subtree: true });

// Also listen for popstate (back/forward navigation)
window.addEventListener("popstate", () => {
  setTimeout(notifyRepoDetected, 100);
});
