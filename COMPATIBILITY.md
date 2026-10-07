# OpenCode compatibility

The package supports OpenCode v1 and v2 with the same npm configuration:

```json
{
  "plugin": ["opencode-line-endings"]
}
```

OpenCode v1 loads the package root (`index.ts`). OpenCode v2 resolves the
`server` export (`server.ts`) before falling back to the root. The entry points
share the line-ending policy: `OPENCODE_LINE_ENDINGS`, then EditorConfig, then
CRLF. Neither plugin API package is needed at runtime.

For a local v2 installation, configure the package directory. If using
standalone file auto-discovery, use `server.ts` for v2 and `index.ts` for v1;
keep `line-endings.ts` alongside the entry point.

The v2 adapter uses tool hooks rather than the v1 `file.edited` event, which
v2's mutation tools do not currently emit. It normalizes successful `edit`,
`write`, and `patch` results after built-in formatting. Patch destinations
come from the tool's applied operations, so moved files are handled and
deleted files are skipped. Shell commands and failed tools are not normalized.

No separate v1/v2 version pin is required for npm installations. A v2-only
release or separate package would also work, but would require v1 users to
keep an older release or change their configured package. A single hybrid
default export is not supported by v2's object-shaped plugin validation.

Quit and restart OpenCode after installing or changing the plugin.
