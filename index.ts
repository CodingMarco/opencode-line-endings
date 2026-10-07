import type { Plugin } from "@opencode-ai/plugin"
import { binary, convert, lineEndings } from "./line-endings.ts"

const SERVICE = "line-endings"

const plugin: Plugin = async (ctx) => {
  const { abs, resolve, normalize } = lineEndings(ctx.directory)
  const log = (level: "debug" | "info" | "warn" | "error", message: string, extra?: Record<string, unknown>) =>
    ctx.client.app.log({ body: { service: SERVICE, level, message, extra } })

  const env = process.env.OPENCODE_LINE_ENDINGS?.toLowerCase()
  const source = (env === "lf" || env === "crlf") ? "env" : "editorconfig/default"
  await log("info", `plugin loaded (source: ${source}, env: ${env ?? "unset"}, default: crlf)`)

  return {
    "tool.execute.before": async (input, output) => {
      if (input.tool === "write") {
        if (!output.args.filePath || typeof output.args.content !== "string") return
        const file = abs(output.args.filePath)
        if (binary(file)) return
        const ending = await resolve(file)
        output.args.content = convert(output.args.content, ending)
        await log("debug", `write -> ${ending}`, { file: output.args.filePath })
      }

      if (input.tool === "edit") {
        if (!output.args.filePath || typeof output.args.newString !== "string") return
        const file = abs(output.args.filePath)
        if (binary(file)) return
        const ending = await resolve(file)
        output.args.newString = convert(output.args.newString, ending)
        await log("debug", `edit -> ${ending}`, { file: output.args.filePath })
      }

      if (input.tool === "multiedit") {
        if (!output.args.filePath || !Array.isArray(output.args.edits)) return
        const file = abs(output.args.filePath)
        if (binary(file)) return
        const ending = await resolve(file)
        for (const edit of output.args.edits) {
          if (typeof edit.newString === "string") {
            edit.newString = convert(edit.newString, ending)
          }
        }
        await log("debug", `multiedit -> ${ending}`, { file: output.args.filePath, count: output.args.edits.length })
      }
    },

    event: async ({ event }) => {
      if (event.type !== "file.edited") return
      const file = event.properties.file
      if (!file || binary(file)) return

      try {
        const ending = await normalize(file)
        if (ending) {
          await log("debug", `normalized full file -> ${ending}`, { file })
        }
      } catch {}
    },
  }
}

export default plugin
