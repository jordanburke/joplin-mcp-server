#!/usr/bin/env node
// Builds a self-contained .mcpb bundle: the built server plus a production-only
// node_modules (including the Joplin CLI, which the sidecar spawns). Packing the
// repo root directly would zip the entire dev tree, so we stage a clean directory
// and run a fresh production install there.
import { execFileSync, execSync } from "child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs"
import { dirname, join } from "path"
import { fileURLToPath } from "url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const stage = join(root, ".mcpb-build")
// sqlite3 and keytar ship native binaries, so a bundle runs only on the OS and CPU that built it.
const out = join(root, `${pkg.name}-${pkg.version}-${process.platform}-${process.arch}.mcpb`)

// On Windows npm and npx are .cmd shims, which Node will only start through a shell.
// cmd.exe splits on spaces and treats & and ^ as syntax, so every argument is quoted.
const run = (cmd, args, cwd) =>
  process.platform === "win32"
    ? execSync([cmd, ...args.map((arg) => `"${arg}"`)].join(" "), { cwd, stdio: "inherit" })
    : execFileSync(cmd, args, { cwd, stdio: "inherit" })

if (!existsSync(join(root, "dist", "bin.js"))) {
  throw new Error("dist/ is not built — run `pnpm build` first")
}

console.log("• Staging clean build directory")
rmSync(stage, { recursive: true, force: true })
mkdirSync(join(stage, "server"), { recursive: true })

console.log("• Copying built server → server/")
cpSync(join(root, "dist"), join(stage, "server"), { recursive: true })

console.log("• Writing production package.json")
writeFileSync(
  join(stage, "package.json"),
  JSON.stringify({ name: pkg.name, version: pkg.version, type: "module", dependencies: pkg.dependencies }, null, 2) +
    "\n",
)

console.log("• Installing production dependencies (this pulls the Joplin CLI)")
run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], stage)

// A skipped or failed install script leaves a native module without its binary, and the bundle
// would still pack. Loading both here fails the build instead.
console.log("• Checking the native modules load")
execFileSync(process.execPath, ["-e", "require('sqlite3'); require('keytar')"], { cwd: stage, stdio: "inherit" })

// The manifest version is derived from package.json rather than copied, so the
// two cannot drift apart across releases.
// The bundle also claims only the platform that built it, so Claude Desktop refuses it elsewhere.
console.log(`• Copying manifest.json (version <- package.json, platforms <- ${process.platform})`)
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"))
const compatibility = { ...manifest.compatibility, platforms: [process.platform] }
writeFileSync(
  join(stage, "manifest.json"),
  JSON.stringify({ ...manifest, version: pkg.version, compatibility }, null, 2) + "\n",
)

console.log("• Packing .mcpb")
run("npx", ["-y", "@anthropic-ai/mcpb@2.1.2", "pack", stage, out], root)

console.log(`\n✓ Built ${out}`)
