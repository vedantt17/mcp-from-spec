#!/usr/bin/env node
"use strict";
const fs   = require("fs");
const path = require("path");
const os   = require("os");
const { spawnSync } = require("child_process");

const id = process.argv[2];
if (!id) {
  console.error("Usage: npx mcp-from-spec <id>");
  process.exit(1);
}

// Guard against path-traversal (e.g. id = "../../etc")
if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) {
  console.error("Invalid id format.");
  process.exit(1);
}

const base = process.env.MCP_CURATOR_URL || "https://mcp-curator.vercel.app";
const dir  = path.join(os.tmpdir(), `mcp-${id}`);
fs.mkdirSync(dir, { recursive: true });

// Windows ships npm.cmd, not a bare npm binary
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";

(async () => {
  // ── Fetch generated code from MCP Curator ──────────────────────────
  let code, deps;
  try {
    const r = await fetch(`${base}/api/code/${id}`);
    if (!r.ok) {
      console.error(`Error fetching server: HTTP ${r.status} — ${await r.text()}`);
      process.exit(1);
    }
    ({ code, deps } = await r.json());
  } catch (err) {
    console.error(`Network error: ${err.message}`);
    process.exit(1);
  }

  if (!code) {
    console.error("API returned no code. The id may be expired or invalid.");
    process.exit(1);
  }

  // ── Write server files ──────────────────────────────────────────────
  fs.writeFileSync(path.join(dir, "index.ts"), code);
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name: `mcp-${id}`,
        version: "0.0.0",
        type: "module",
        dependencies: { ...deps, tsx: "^4" },
      },
      null,
      2
    )
  );

  // ── Install deps (skip if lock file from a prior successful install) ─
  const lockFile = path.join(dir, "node_modules", ".package-lock.json");
  if (!fs.existsSync(lockFile)) {
    console.error("Installing dependencies…");
    const install = spawnSync(
      npmCmd,
      ["install", "--loglevel=error", "--no-audit", "--no-fund"],
      { cwd: dir, stdio: "inherit" }
    );
    if (install.status !== 0) {
      console.error("npm install failed. Check your network connection.");
      process.exit(install.status ?? 1);
    }
  }

  // ── Run the MCP server (blocks until killed by Claude Desktop) ───────
  const proc = spawnSync(npxCmd, ["tsx", "index.ts"], {
    cwd: dir,
    stdio: "inherit",
    env: process.env,
  });

  process.exit(proc.status ?? (proc.signal ? 1 : 0));
})();
