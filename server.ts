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
      if (event.tool !== "patch") {
        if ((event.tool === "edit" || event.tool === "write") && record(event.input) && typeof event.input.path === "string") {
          await normalize(event.input.path)
        }
        return
      }

      const { output, metadata } = event.result
      const files = new Set<string>()
      if (record(output) && Array.isArray(output.applied)) {
        for (const change of output.applied) {
          if (!record(change) || typeof change.target !== "string") continue
          if (change.type === "delete") files.delete(change.target)
          else files.add(change.target)
        }
      } else if (Array.isArray(metadata?.files)) {
        for (const change of metadata.files) {
          if (!record(change) || typeof change.file !== "string") continue
          if (change.status === "deleted") files.delete(change.file)
          else if (change.status === "added" || change.status === "modified") files.add(change.file)
        }
      }
      for (const file of files) {
        try {
          await normalize(file)
        } catch (error) {
          if (!record(error) || error.code !== "ENOENT") throw error
        }
      }
    })
    return async () => {
      await after.dispose()
      await before.dispose()
    }
  },
} satisfies Plugin
