import type { Plugin } from "@opencode/plugin/promise/plugin"
import { binary, convert, lineEndings } from "./line-endings.ts"

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export default {
  id: "opencode-line-endings",
  async setup(ctx) {
    const { resolve, normalize } = lineEndings(ctx.location.directory)
    const before = await ctx.tool.hook("execute.before", async (event) => {
      if (!record(event.input) || typeof event.input.path !== "string" || binary(event.input.path)) return
      if (event.tool !== "write" || typeof event.input.content !== "string") return
      event.input.content = convert(event.input.content, await resolve(event.input.path))
    })
    const after = await ctx.tool.hook("execute.after", async (event) => {
      if (event.status !== "completed") return
      if (event.tool !== "edit" && event.tool !== "write" && event.tool !== "patch") return
      const output = event.result.output
      const files: string[] = []
      if (event.tool === "patch" && record(output) && Array.isArray(output.applied)) {
        for (const change of output.applied) {
          if (record(change) && change.type !== "delete" && typeof change.target === "string") {
            files.push(change.target)
          }
        }
      } else if (record(event.input) && typeof event.input.path === "string") {
        files.push(event.input.path)
      }
      for (const file of new Set(files)) await normalize(file)
    })
    return async () => {
      await after.dispose()
      await before.dispose()
    }
  },
} satisfies Plugin
