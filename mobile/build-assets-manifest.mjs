#!/usr/bin/env node
// DOT/MUSE helper: hash the seven mobile visual files and write mobile/assets.manifest.json.
//
// This tool NEVER generates, selects, downloads, copies or moves artwork. It only
// reads existing mobile/assets/{lake,sea,night,arch,wave,leaf,city}.webp files, rejects
// missing / non-WebP / retired SUP-042/r6 bytes, computes bytes + SHA-256, and
// writes the manifest in the schema of docs/current/AAOS-MOBILE-ASSET-CONTRACT.md.
// Provider-owned fields (schema/contract/authority/brand) are derived from the
// current pinned SUP-044 authority, never edited by hand here.
//
// Usage:
//   node mobile/build-assets-manifest.mjs             compute and write the manifest
//   node mobile/build-assets-manifest.mjs --check     verify only; exit 0 only if ready and the manifest matches
//   node mobile/build-assets-manifest.mjs --design-root <checkout>   check another repo checkout (tests)
//   node mobile/build-assets-manifest.mjs --help
import {createHash} from 'node:crypto'
import {existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {EXPECTED, REQUIRED_VISUALS, RETIRED_R6_SHA256, VISUAL_SLOTS, verifyAuthority, verifyManifest} from './authority.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const sha256 = data => createHash('sha256').update(data).digest('hex')
const USAGE = [
  'Usage: node mobile/build-assets-manifest.mjs [--check] [--design-root <checkout>] [--help]',
  '',
  '  (no flag)  hash mobile/assets/<slot>.webp for lake,sea,night,arch,wave,leaf,city and write',
  '             mobile/assets.manifest.json; refuses to write a partial manifest',
  '  --check    verify the seven files and that the manifest already matches; never writes',
  '  --design-root <checkout>  read authority/assets/manifest from another AAOS checkout',
  '  --help     show this help',
  '',
  'The helper only hashes existing mobile/assets/<slot>.webp files. It does not create,',
  'select or copy artwork, and it rejects retired SUP-042/r6 bytes even under mobile/assets/.',
  'After it reports READY, run: node mobile/check-authority.mjs',
].join('\n')

function parseArgs(argv) {
  const options = {check: false, designRoot: null, help: false}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--check') options.check = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--design-root') {
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw Error('--design-root requires a checkout path')
      options.designRoot = value
    } else throw Error(`unknown argument: ${arg} (try --help)`)
  }
  return options
}

function readExistingManifest(manifestPath) {
  if (!existsSync(manifestPath)) return {value: null, readable: false, exists: false}
  try {
    const value = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {value: null, readable: false, exists: true}
    return {value, readable: true, exists: true}
  } catch {
    return {value: null, readable: false, exists: true}
  }
}

function inspectVisuals(designRoot) {
  const assetsDir = join(designRoot, 'mobile', 'assets')
  const missing = []
  const problems = []
  const visuals = []
  let assetsReal = null
  try { assetsReal = realpathSync(assetsDir) } catch { /* missing directory: all slots pending */ }
  if (assetsReal) {
    let allowed = null
    try { allowed = realpathSync(designRoot) + sep + ['mobile', 'assets'].join(sep) } catch { /* design root verified later */ }
    if (allowed && assetsReal !== allowed) {
      return {visuals: [], missing: [], problems: ['mobile/assets: resolved directory is outside the expected repository path'], unexpected: []}
    }
  }
  for (const key of REQUIRED_VISUALS) {
    const rel = EXPECTED.visualPrefix + key + '.webp'
    let fileReal
    try { fileReal = realpathSync(join(designRoot, rel)) } catch { missing.push(rel); continue }
    if (assetsReal && !fileReal.startsWith(assetsReal + sep)) {
      problems.push(`${rel}: resolved file is outside mobile/assets/`)
      continue
    }
    let info
    try { info = statSync(fileReal) } catch { missing.push(rel); continue }
    if (!info.isFile()) { problems.push(`${rel}: not a regular file`); continue }
    let data
    try { data = readFileSync(fileReal) } catch (error) { problems.push(`${rel}: cannot read (${error.code || error.message})`); continue }
    if (!(data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP')) {
      problems.push(`${rel}: not a RIFF/WEBP image`)
      continue
    }
    const hash = sha256(data)
    if (Object.hasOwn(RETIRED_R6_SHA256, hash)) {
      problems.push(`${rel}: bytes are the retired SUP-042/r6 ${RETIRED_R6_SHA256[hash]} artwork; supply a SUP-044 mobile visual instead`)
      continue
    }
    visuals.push({key, url: VISUAL_SLOTS[key].url, path: rel, bytes: data.length, sha256: hash, media_type: EXPECTED.visualMediaType})
  }
  let unexpected = []
  if (assetsReal) {
    try {
      const expectedNames = new Set(REQUIRED_VISUALS.map(key => key + '.webp'))
      unexpected = readdirSync(assetsReal, {withFileTypes: true})
        .filter(entry => entry.isFile() && !entry.name.startsWith('.') && !expectedNames.has(entry.name))
        .map(entry => EXPECTED.visualPrefix + entry.name)
    } catch { /* only a warning */ }
  }
  return {visuals, missing, problems, unexpected}
}

function buildManifest(base, authority, visuals) {
  const extra = {...base}
  for (const key of ['schema', 'contract', 'owner', 'note', 'authority', 'brand', 'visuals']) delete extra[key]
  return {
    ...extra,
    schema: EXPECTED.manifestSchema,
    contract: EXPECTED.contract,
    owner: typeof base.owner === 'string' && base.owner ? base.owner : 'DOT/MUSE',
    ...(typeof base.note === 'string' ? {note: base.note} : {}),
    authority: {
      registry: EXPECTED.registry,
      decision: authority.decision,
      supersession: authority.supersession,
      version: authority.version,
    },
    brand: {
      url: EXPECTED.brandUrl,
      path: authority.brand.path,
      bytes: authority.brand.bytes,
      sha256: authority.brand.sha256,
      media_type: EXPECTED.brandMediaType,
      render: EXPECTED.brandRender,
    },
    visuals,
  }
}

function printVisuals(visuals) {
  for (const visual of visuals) console.log(`  ${visual.key.padEnd(5)} ${visual.path}  ${visual.bytes} bytes  ${visual.sha256}`)
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) { console.log(USAGE); return 0 }
  const designRoot = resolve(options.designRoot ? resolve(process.cwd(), options.designRoot) : join(here, '..'))
  const manifestPath = join(designRoot, EXPECTED.manifest)
  if (!existsSync(designRoot) || !statSync(designRoot).isDirectory()) {
    console.error(`FAIL invalid design root: ${options.designRoot || designRoot}`)
    return 1
  }
  console.log(`design root: ${options.designRoot ? options.designRoot : 'repository checkout owning mobile/'}`)
  console.log(`manifest: ${EXPECTED.manifest}`)

  // Current SUP-044 authority + shared brand + approved visual input are verified
  // first; the helper never writes a manifest pinned to a stale/unknown authority.
  const authority = verifyAuthority(designRoot)
  console.log(`authority: ${authority.decision} / ${authority.supersession} / ${authority.version}`)

  const existing = readExistingManifest(manifestPath)
  const base = existing.readable ? existing.value : {}
  const {visuals, missing, problems, unexpected} = inspectVisuals(designRoot)
  const baseSummary = {missing, unexpected: unexpected.slice(0, 20)}

  if (missing.length || problems.length) {
    const state = problems.length ? 'INVALID_ASSETS' : 'PENDING_DOT_MUSE'
    console.error(`mobile assets manifest: ${state} — ${visuals.length}/${REQUIRED_VISUALS.length} usable; refusing to write a partial or invalid manifest`)
    if (missing.length) console.error(`  missing: ${missing.join(', ')}`)
    for (const problem of problems) console.error(`  problem: ${problem}`)
    console.error('  expected files: ' + REQUIRED_VISUALS.map(key => EXPECTED.visualPrefix + key + '.webp').join(', '))
    console.error('  contract: ' + EXPECTED.contract)
    console.log('SUMMARY ' + JSON.stringify({ok: false, state, written: false, present: visuals.length, required: REQUIRED_VISUALS.length, ...baseSummary}))
    return 1
  }

  const manifest = buildManifest(base, authority, visuals)
  if (options.check) {
    const matches = existing.readable && isDeepStrictEqual(existing.value, manifest)
    if (!matches) {
      console.error('mobile assets manifest: MANIFEST_STALE — the seven files are valid but the manifest does not match them')
      console.error('  run: node mobile/build-assets-manifest.mjs')
      console.log('SUMMARY ' + JSON.stringify({ok: false, state: 'MANIFEST_STALE', written: false, manifest_matches: false, visuals: visuals.length, ...baseSummary}))
      return 1
    }
    console.log(`mobile assets manifest: OK — ${visuals.length}/${REQUIRED_VISUALS.length} visuals, manifest matches mobile/assets/<slot>.webp`)
    printVisuals(visuals)
    if (unexpected.length) console.log(`  note: files not listed in the manifest (never served): ${unexpected.join(', ')}`)
    console.log('next: node mobile/check-authority.mjs  # expects state DOT_MUSE_VISUALS_PRESENT')
    console.log('SUMMARY ' + JSON.stringify({ok: true, state: 'READY', written: false, manifest_matches: true, visuals: visuals.length, ...baseSummary}))
    return 0
  }

  const text = JSON.stringify(manifest, null, 2) + '\n'
  writeFileSync(manifestPath, text)
  // Re-read through the provider validator so a written manifest is known to
  // match the authority/brand schema (does not need PDF.js or any npm install).
  const verified = verifyManifest(designRoot, authority)
  if (verified.missing.length) throw Error('written manifest is still missing visuals: ' + verified.missing.join(', '))
  console.log(`mobile assets manifest: READY — wrote ${EXPECTED.manifest} (${Buffer.byteLength(text)} bytes, sha256 ${sha256(Buffer.from(text))})`)
  printVisuals(visuals)
  if (unexpected.length) console.log(`  note: files not listed in the manifest (never served): ${unexpected.join(', ')}`)
  console.log('verified: 7/7 visuals resolve against the current authority and shared brand')
  console.log('next: node mobile/check-authority.mjs  # expects state DOT_MUSE_VISUALS_PRESENT')
  console.log('SUMMARY ' + JSON.stringify({ok: true, state: 'READY', written: true, manifest_matches: true, visuals: visuals.length, ...baseSummary}))
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  console.error('FAIL ' + (error?.code ? `[${error.code}] ` : '') + (error?.message || error))
  process.exitCode = 1
}
