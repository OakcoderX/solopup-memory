import { readFileSync } from 'node:fs'

export function loadInjections() {
  const corpus = JSON.parse(readFileSync(new URL('./injections.json', import.meta.url), 'utf8'))
  const marker = '<synthetic-google-api-key>'
  // Assemble the synthetic Google API key only when running tests or evaluations.
  const googleKeyFixture = 'AIza' + 'e'.repeat(35)
  for (const entry of corpus.entries) {
    entry.payload = entry.payload.replace(marker, googleKeyFixture)
  }
  return corpus
}
