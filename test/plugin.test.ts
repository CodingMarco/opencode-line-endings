import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import type { Plugin } from "@opencode/plugin/promise/plugin"
import legacy from "../index.ts"
import plugin from "../server.ts"

type Context = Parameters<Plugin["setup"]>[0]
type Hook = Context["tool"]["hook"]
type Event = Parameters<Parameters<Hook>[1]>[0]

async function fixture(run: (directory: string) => Promise<void>) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-line-endings-"))
  const env = process.env.OPENCODE_LINE_ENDINGS
  delete process.env.OPENCODE_LINE_ENDINGS
  try {
    await run(directory)
  } finally {
    if (env === undefined) delete process.env.OPENCODE_LINE_ENDINGS
    else process.env.OPENCODE_LINE_ENDINGS = env
    await fs.rm(directory, { recursive: true, force: true })
  }
}

async function host(directory: string) {
  const hooks = new Map<string, (event: Event) => Promise<void> | void>()
  const cleanup = await plugin.setup({
    location: { directory },
    tool: {
      hook: async (name: string, callback: (event: Event) => Promise<void> | void) => {
        hooks.set(name, callback)
        return { dispose: async () => { hooks.delete(name) } }
      },
    },
  } as unknown as Context)
  async function after(tool: string, input: unknown, result: { output?: unknown; metadata?: unknown } = {}, status = "completed") {
    await hooks.get("execute.after")!({ tool, input, status, result } as Event)
  }
  return { hooks, cleanup, after }
}

test("package resolves distinct v1 and v2 entry points", () => {
  assert.ok(import.meta.resolve("opencode-line-endings").endsWith("/index.ts"))
  assert.ok(import.meta.resolve("opencode-line-endings/server").endsWith("/server.ts"))
  assert.equal(typeof legacy, "function")
  assert.equal(plugin.id, "opencode-line-endings")
  assert.equal(typeof plugin.setup, "function")
})

test("v2 normalizes patch destinations from file metadata after formatting", () => fixture(async (directory) => {
  const { after } = await host(directory)
  const added = path.join(directory, "added.txt")
  const updated = path.join(directory, "updated.txt")
  const moved = path.join(directory, "moved.txt")
  await fs.writeFile(added, "one\ntwo\n")
  await fs.writeFile(updated, "\uFEFFbefore\r\nnew\nafter\r\n")
  await fs.writeFile(moved, "formatted\n")
  await after("patch", { patchText: "unused" }, {
    output: {},
    metadata: { files: [
      { file: "added.txt", status: "added" },
      { file: "updated.txt", status: "modified" },
      { file: "moved-from.txt", status: "modified" },
      { file: "moved.txt", status: "modified" },
      { file: "deleted.txt", status: "deleted" },
    ] },
  })
  assert.equal(await fs.readFile(added, "utf8"), "one\r\ntwo\r\n")
  assert.equal(await fs.readFile(updated, "utf8"), "\uFEFFbefore\r\nnew\r\nafter\r\n")
  assert.equal(await fs.readFile(moved, "utf8"), "formatted\r\n")
  await assert.rejects(fs.access(path.join(directory, "moved-from.txt")), { code: "ENOENT" })
  await assert.rejects(fs.access(path.join(directory, "deleted.txt")), { code: "ENOENT" })
}))

test("v2 respects per-file EditorConfig and environment overrides", () => fixture(async (directory) => {
  await fs.writeFile(path.join(directory, ".editorconfig"), "root = true\n\n[*.txt]\nend_of_line = lf\n\n[*.cmd]\nend_of_line = crlf\n")
  const { after } = await host(directory)
  const text = path.join(directory, "file.txt")
  const command = path.join(directory, "file.cmd")
  await fs.writeFile(text, "one\r\ntwo\r\n")
  await fs.writeFile(command, "one\ntwo\n")
  await after("patch", {}, { output: { applied: [
    { type: "update", target: text },
    { type: "add", target: command },
  ] } })
  assert.equal(await fs.readFile(text, "utf8"), "one\ntwo\n")
  assert.equal(await fs.readFile(command, "utf8"), "one\r\ntwo\r\n")
  process.env.OPENCODE_LINE_ENDINGS = "CRLF"
  await after("edit", { path: "file.txt" })
  assert.equal(await fs.readFile(text, "utf8"), "one\r\ntwo\r\n")
}))

test("v2 handles write input, successful edit/write output and hook cleanup", () => fixture(async (directory) => {
  const { hooks, after, cleanup } = await host(directory)
  const input = { path: "file.txt", content: "one\ntwo\n" }
  await hooks.get("execute.before")!({ tool: "write", input } as Event)
  assert.equal(input.content, "one\r\ntwo\r\n")
  const file = path.join(directory, input.path)
  await fs.writeFile(file, "formatter\n")
  await after("write", input, {})
  assert.equal(await fs.readFile(file, "utf8"), "formatter\r\n")
  await fs.writeFile(file, "edit\n")
  await after("edit", { path: file }, {})
  assert.equal(await fs.readFile(file, "utf8"), "edit\r\n")
  await cleanup()
  assert.equal(hooks.size, 0)
}))

test("v2 skips binaries, unrelated tools and failures", () => fixture(async (directory) => {
  const { after } = await host(directory)
  const binary = path.join(directory, "file.bin")
  const text = path.join(directory, "file.txt")
  const bytes = Buffer.from([0xff, 0, 10, 13, 10])
  await fs.writeFile(binary, bytes)
  await fs.writeFile(text, "one\n")
  await after("write", { path: binary }, {})
  await after("shell", { path: text }, {})
  await after("edit", { path: text }, {}, "error")
  assert.deepEqual(await fs.readFile(binary), bytes)
  assert.equal(await fs.readFile(text, "utf8"), "one\n")
}))

test("v1 retains argument conversion and file.edited normalization", () => fixture(async (directory) => {
  const hooks = await legacy({
    directory,
    client: { app: { log: async () => ({}) } },
  } as unknown as Parameters<typeof legacy>[0])
  const input = { tool: "write", sessionID: "session", callID: "call" }
  const output = { args: { filePath: "file.txt", content: "one\ntwo\n" } }
  await hooks["tool.execute.before"]!(input, output)
  assert.equal(output.args.content, "one\r\ntwo\r\n")
  const file = path.join(directory, "file.txt")
  await fs.writeFile(file, "formatted\n")
  await hooks.event!({ event: { type: "file.edited", properties: { file } } })
  assert.equal(await fs.readFile(file, "utf8"), "formatted\r\n")
}))
