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

/** List the tools declared by the active root for this agent. */
export function declaredToolNames(tools, agent) {
  const entries = typeof tools?.schemas === 'function' ? tools.schemas(agent) : tools.getAll(agent)
  return entries.map(tool => tool.name)
}

const RETAINED_CONTEXT_HOSTS = new Set(['0.2.2-rc.5', '0.3.0-rc.1', '0.3.0-rc.2'])

/** Enable the continuation transport on verified snapshot protocol versions. */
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
      if (manifest.name === '@deepseek-ai/dsh-app-boot' && RETAINED_CONTEXT_HOSTS.has(manifest.version)) return true
    } catch { /* Unknown host: keep its existing shared transport. */ }
  }
  return false
}
