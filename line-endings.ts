import { parse } from "editorconfig"
import fs from "node:fs/promises"
import path from "node:path"

type LineEnding = "lf" | "crlf"

export function convert(text: string, ending: LineEnding): string {
  const lf = text.replaceAll("\r\n", "\n")
  return ending === "crlf" ? lf.replaceAll("\n", "\r\n") : lf
}

const BINARY = new Set([
  ".exe", ".dll", ".bin", ".so", ".dylib", ".o", ".a", ".lib",
  ".zip", ".tar", ".gz", ".bz2", ".7z", ".rar", ".xz",
  ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".ico",
  ".tif", ".tiff", ".avif", ".heic", ".svg",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".mp3", ".mp4", ".wav", ".avi", ".mov", ".mkv", ".webm",
  ".flac", ".ogg", ".aac",
  ".sqlite", ".db", ".wasm",
])

export function binary(file: string): boolean {
  return BINARY.has(path.extname(file).toLowerCase())
}

export function lineEndings(directory: string) {
  const cache = new Map()

  function abs(file: string): string {
    return path.isAbsolute(file) ? file : path.resolve(directory, file)
  }

  async function resolve(file: string): Promise<LineEnding> {
    const env = process.env.OPENCODE_LINE_ENDINGS?.toLowerCase()
    if (env === "lf" || env === "crlf") return env
    try {
      const config = await parse(abs(file), { cache })
      if (config.end_of_line === "lf") return "lf"
      if (config.end_of_line === "crlf") return "crlf"
    } catch {}
    return "crlf"
  }

  async function normalize(file: string): Promise<LineEnding | undefined> {
    if (binary(file)) return
    const target = abs(file)
    const ending = await resolve(target)
    const content = await fs.readFile(target, "utf-8")
    const converted = convert(content, ending)
    if (content === converted) return
    await fs.writeFile(target, converted, "utf-8")
    return ending
  }

  return { abs, resolve, normalize }
}
