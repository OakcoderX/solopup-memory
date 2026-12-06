import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, join } from 'node:path'

/** Public active-service lookup, with an older-host/test-context compatibility path. */
export function optionalService(ctx, name) {
  try {
    if (typeof ctx?.get === 'function') return ctx.get(name)
    if (typeof ctx?.reflect?.get === 'function') return ctx.reflect.get(name)
    return ctx?.[name]
  } catch { return undefined }
}

/** The continuation transport is verified only on this exact snapshot protocol. */
export function supportsRetainedMemoryContext(ctx, launch = process) {
  if (typeof optionalService(ctx,'systemPrompt')?.refreshContext !== 'function') return false
  const entries = [launch.argv?.[1]]
  if (launch.resourcesPath) entries.push(join(launch.resourcesPath,'app.asar','dsh','node_modules','@deepseek-ai','dsh','lib','bin.js'))
  for (const entry of entries) {
    if (typeof entry !== 'string' || !isAbsolute(entry)) continue
    try {
      // Resolve exported metadata from the host entry, not from the plugin's dependencies.
      const path = createRequire(entry).resolve('@deepseek-ai/dsh-app-boot/package.json')
      const manifest = JSON.parse(readFileSync(path,'utf8'))
      if (manifest.name === '@deepseek-ai/dsh-app-boot' && manifest.version === '0.2.2-rc.5') return true
    } catch { /* Unknown host: keep its existing shared transport. */ }
  }
  return false
}
