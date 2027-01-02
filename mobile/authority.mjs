// Provider-side shared asset contract for the AAOS mobile companion (SUP-044).
//
// DSH owns this verifier and the serving rules. DOT/MUSE owns the seven mobile
// visual slots and the bytes they place under mobile/assets/. The contract
// verifies the current Sideglass UI authority, the hash-pinned shared brand and
// every manifest visual before any route is built. It never reads the retired
// SUP-042/r6 archive, the old archived index.html or any placeholder image.
//
// Contract: docs/current/AAOS-MOBILE-ASSET-CONTRACT.md
import {createHash} from 'node:crypto'
import {readFileSync, realpathSync, statSync} from 'node:fs'
import {isAbsolute, join, posix, resolve, sep} from 'node:path'

export class AssetContractError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AssetContractError'
    this.code = code
  }
}

const fail = (code, message) => { throw new AssetContractError(code, message) }

// Pinned current authority (SUP-044, OWNER-SIDEGLASS-AUTHORITY-20261225).
// A future authority needs a reviewed update here; unknown or older authority
// fails closed instead of silently reusing retired material.
export const EXPECTED = Object.freeze({
  registry: 'docs/current/AAOS-UI-AUTHORITY.json',
  activeExecution: 'docs/current/AAOS-ACTIVE-EXECUTION.json',
  uiContract: 'config/product/UI_CONTRACT_V2.json',
  schema: 'aaos.ui-authority/v2',
  decision: 'OWNER-SIDEGLASS-AUTHORITY-20261225',
  supersession: 'SUP-044',
  version: '20261225-sideglass-owner',
  entry: 'frontend/src/main.tsx',
  visualInput: 'frontend/src/assets/sideglass/approved-lake-orbit.png',
  visualInputBytes: 1753871,
  visualInputSha256: 'a615326cff4079b902fa5a15a07ceae505acc9bc8946e6e4c955b155b2c4e778',
  visualInputWidth: 1672,
  visualInputHeight: 941,
  brand: 'src-tauri/icons/icon.png',
  brandBytes: 667368,
  brandSha256: '8e2a2f8122446c63d8d81a0924d5c1d6f7aca84e13bc61fb9e358515bc132480',
  sourceIndex: 'docs/current/AAOS-VISUAL-SOURCE-INDEX.json',
  sourceIndexSha256: '81d2559d5fa945bd900f3bdacbf8171e2eec9aaa261f9c0f4e0617cf3a9f70a5',
  baselineCommit: 'c367786f73b24e6843622601f8d027109e6ae30d',
  manifest: 'mobile/assets.manifest.json',
  manifestSchema: 'aaos.mobile-assets/v1',
  contract: 'docs/current/AAOS-MOBILE-ASSET-CONTRACT.md',
  brandUrl: '/brand-icon.png',
  brandRender: Object.freeze({
    url: '/brand-glass.png', path: 'frontend/src/assets/brand/AAOS-Lockup.png',
    bytes: 1619139, sha256: '605334d1398f3224aa84f696ed606d84fd562be680fd83b5f84b8bf561a85e3f',
    media_type: 'image/png',
  }),
  brandMediaType: 'image/png',
  visualPrefix: 'mobile/assets/',
  visualMediaType: 'image/webp',
})

// Install sizes are bounded resamples of the same authority-pinned 639x639 user brand.
// They are not separate artworks, replacement brand marks, or an independent license.
// The original shared icon and existing paths stay unchanged.
export const INSTALL_ICONS=Object.freeze([
  Object.freeze({"url":"/brand-icon-192.png","file":"brand-icon-192.png","size":192,"bytes":49976,"sha256":"61b9ad6cdc80eae2b74fbaeebb82439205786c3e3c8e866f7a2479481ae2a992"}),
  Object.freeze({"url":"/brand-icon-512.png","file":"brand-icon-512.png","size":512,"bytes":283993,"sha256":"36909a865f19b1009ab416957568f5b7380dacc8f6cd5e1b333e684200388d69"})
])

// Fixed URL slots still requested by the unchanged mobile P0 interface. The
// names are legacy URL keys only: DOT/MUSE decides the Sideglass mobile visual
// bytes, DSH only refuses to serve anything that is missing or unverified.
export const VISUAL_SLOTS = Object.freeze({
  lake: {url: '/lake.webp', role: 'historical source only; not distributed by mobile'},
  sea: {url: '/sea.webp', role: 'historical source only; not distributed by mobile'},
  night: {url: '/night.webp', role: 'historical source only; not distributed by mobile'},
  arch: {url: '/arch.webp', role: 'PDF row/card illustration (app.js art)'},
  wave: {url: '/wave.webp', role: 'subtitle row/card illustration (app.js art)'},
  leaf: {url: '/leaf.webp', role: 'note row/card illustration (app.js art)'},
  city: {url: '/city.webp', role: 'link row/card illustration (app.js art)'},
})
export const REQUIRED_VISUALS = Object.freeze(Object.keys(VISUAL_SLOTS))
// The seven pinned source/authority records remain intact for historical review.
// The actual mobile app only uses these four card arts. The three old default
// backgrounds are intentionally absent from both offline distribution surfaces.
export const DISTRIBUTED_VISUALS = Object.freeze(['arch','wave','leaf','city'])
export function distributedVisualRoutes(manifest) {
  return DISTRIBUTED_VISUALS.map(key => {
    const visual=manifest.visuals.get(key)
    if (!visual || !Buffer.isBuffer(visual.data) || visual.url !== VISUAL_SLOTS[key].url)
      fail('MOBILE_VISUALS_PENDING','Distributed visual missing or invalid: '+key)
    return [visual.url,[EXPECTED.visualMediaType,visual.data]]
  })
}


// Exact retired SUP-042/r6 artwork bytes (the historical tide/*.webp images and
// the r6-embedded wave.webp). Copying them into mobile/assets/ does not make
// them current SUP-044 mobile visuals; the provider contract rejects the bytes
// themselves, not only their old paths.
export const RETIRED_R6_SHA256 = Object.freeze({
  '85bcdc0efb9b892b7dc9ad7b79d6822990d45606abc55fa9770d400b70f718f7': 'sea',
  'a9e57d6a7fa17ef3e123782527dc826359c8295ae1ebedf0d87d48c8d6b48964': 'night',
  '9bcc739b1194a4fae4d1f9be1bd7c848f70e5a41de82c507e6cf46823796e4e9': 'arch',
  '8859201eee2eb57367a53b8aa54928ecf471c96842b3e918e6a7af40c8f13b75': 'wave',
  '69351ef2a2f625c6ed75398f8c6e7a24d477c54ff6ea56b59e3c9bc004ae5f7f': 'leaf',
  '848cb4cdf40e911febe27bbaad30cde956fc4736759ec92d7fd24f94f2b49e0c': 'city',
})

const sha256 = data => createHash('sha256').update(data).digest('hex')

function assertRelative(rel, code, what) {
  const bad = reason => fail(code, `${what} must be a safe repo-relative POSIX path (${reason}): ${JSON.stringify(rel)}`)
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 300) bad('empty or too long')
  if (isAbsolute(rel) || rel.includes('\\') || rel.includes(':') || /[\0\r\n]/.test(rel)) bad('absolute, backslash, colon or control character')
  const parts = rel.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) bad('empty, dot or parent segment')
  if (posix.normalize(rel) !== rel) bad('not normalized')
  return rel
}

// Reads a pinned repo-relative file only after containment checks. `under`, when
// present, additionally requires the resolved physical file to stay below that
// repo-relative directory (so a symlink inside mobile/assets cannot borrow old
// r6 material from elsewhere in the checkout).
function readPinned(designRoot, rel, {what, invalidCode, missingCode, under}) {
  assertRelative(rel, invalidCode, what)
  let realRoot
  try { realRoot = realpathSync(designRoot) } catch (error) {
    fail(invalidCode, `${what}: design root is not readable (${designRoot}): ${error.code || error.message}`)
  }
  let file
  try { file = realpathSync(resolve(designRoot, rel)) } catch (error) {
    fail(error.code === 'ENOENT' ? (missingCode ?? invalidCode) : invalidCode,
      `${what}: ${error.code === 'ENOENT' ? 'file missing' : 'cannot resolve'}: ${rel}`)
  }
  if (file !== realRoot && !file.startsWith(realRoot + sep)) {
    fail(invalidCode, `${what}: resolved path escapes the design root: ${rel}`)
  }
  if (under) {
    const prefix = realRoot + sep + under.replace(/\/+$/, '').split('/').join(sep) + sep
    if (!file.startsWith(prefix)) fail(invalidCode, `${what}: resolved file is outside ${under}: ${rel}`)
  }
  let info
  try { info = statSync(file) } catch (error) { fail(invalidCode, `${what}: cannot stat ${rel}: ${error.code || error.message}`) }
  if (!info.isFile()) fail(invalidCode, `${what}: not a regular file: ${rel}`)
  try { return readFileSync(file) } catch (error) { fail(invalidCode, `${what}: cannot read ${rel}: ${error.code || error.message}`) }
}

function readJson(designRoot, rel, code, what) {
  const data = readPinned(designRoot, rel, {what, invalidCode: code, missingCode: code})
  try { return JSON.parse(data.toString('utf8')) } catch { fail(code, `${what}: invalid JSON: ${rel}`) }
}

function pngSize(data) {
  if (data.length < 24 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null
  if (data.subarray(12, 16).toString('ascii') !== 'IHDR') return null
  return [data.readUInt32BE(16), data.readUInt32BE(20)]
}

export function verifiedInstallIconRoute(icon,data){
  const dims=Buffer.isBuffer(data)?pngSize(data):null
  if(!INSTALL_ICONS.includes(icon)||!dims||data.length!==icon.bytes||
      sha256(data)!==icon.sha256||dims.some(n=>n!==icon.size))
    fail('INSTALL_ICON_MISMATCH','Pinned install icon bytes or dimensions do not match: '+icon?.url)
  return ['image/png',data]
}

export function verifiedInstallManifest(data){
  let manifest
  try{manifest=JSON.parse(data.toString('utf8'))}catch{fail('INSTALL_MANIFEST_MISMATCH','Invalid install manifest')}
  const expected=[{src:EXPECTED.brandUrl,sizes:'639x639',type:EXPECTED.brandMediaType},
    ...INSTALL_ICONS.map(icon=>({src:icon.url,sizes:icon.size+'x'+icon.size,type:'image/png'}))]
  if(!Array.isArray(manifest?.icons)||manifest.icons.length!==expected.length||
      !expected.every(e=>manifest.icons.some(i=>i?.src===e.src&&i?.sizes===e.sizes&&i?.type===e.type)))
    fail('INSTALL_MANIFEST_MISMATCH','Install manifest must declare the shared brand and its exact pinned sizes')
  return ['application/manifest+json',data]
}

function isWebp(data) {
  return data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP'
}

/**
 * Verify the current SUP-044 authority, its bound visual source index, the
 * exact approved visual input raster and the hash-pinned shared brand mark.
 * Throws AssetContractError on any missing, stale or unknown authority.
 */
export function verifyAuthority(designRoot) {
  const root = resolve(designRoot)
  const ui = readJson(root, EXPECTED.registry, 'AUTHORITY_UNREADABLE', 'UI authority registry')
  if (!ui || typeof ui !== 'object' || Array.isArray(ui)
      || ui.schema !== EXPECTED.schema || ui.decision !== EXPECTED.decision
      || ui.supersession !== EXPECTED.supersession || ui.version !== EXPECTED.version
      || ui.entry !== EXPECTED.entry) {
    const found = ui && typeof ui === 'object' && !Array.isArray(ui)
      ? [ui.schema, ui.decision, ui.supersession, ui.version, ui.entry].join(' / ')
      : String(ui)
    fail('AUTHORITY_NOT_SUP_044',
      `The current UI authority must be ${EXPECTED.schema} ${EXPECTED.decision} ${EXPECTED.supersession} ${EXPECTED.version} entry ${EXPECTED.entry}; found ${found}. SUP-042/r6 or unknown authority is not accepted.`)
  }

  // Active selection must still point at this SUP-044 registry and decision.
  const control = readJson(root, EXPECTED.activeExecution, 'AUTHORITY_ROUTING_MISMATCH', 'active execution pointer')
  if (!control || control.ui_design_authority !== EXPECTED.registry) {
    fail('AUTHORITY_ROUTING_MISMATCH', `Active execution ui_design_authority must be ${EXPECTED.registry}; found ${JSON.stringify(control?.ui_design_authority)}.`)
  }
  const selectedName = typeof control.owner_scope_current?.latest_execution_overlay === 'string'
    ? control.owner_scope_current.latest_execution_overlay.split('.').at(-1) : ''
  const selected = selectedName ? control.execution_control?.[selectedName] : undefined
  if (!selected || selected.supersession !== EXPECTED.supersession || selected.design !== EXPECTED.registry) {
    fail('AUTHORITY_ROUTING_MISMATCH',
      `Active execution overlay ${JSON.stringify(selectedName)} must select ${EXPECTED.supersession} at ${EXPECTED.registry}; found supersession ${JSON.stringify(selected?.supersession)} design ${JSON.stringify(selected?.design)}.`)
  }
  const contract = readJson(root, EXPECTED.uiContract, 'AUTHORITY_ROUTING_MISMATCH', 'UI contract')
  const declared = contract?.uiDesignAuthority
  if (!declared || declared.registry !== EXPECTED.registry || declared.decision !== EXPECTED.supersession) {
    fail('AUTHORITY_ROUTING_MISMATCH', `UI contract uiDesignAuthority must be ${EXPECTED.supersession} at ${EXPECTED.registry}.`)
  }

  // Bound visual source index: hash pinned by the registry and by this contract.
  if (ui.source_index !== EXPECTED.sourceIndex) fail('SOURCE_INDEX_MISMATCH', `Authority source_index must be ${EXPECTED.sourceIndex}.`)
  const indexData = readPinned(root, EXPECTED.sourceIndex, {what: 'visual source index', invalidCode: 'SOURCE_INDEX_MISMATCH', missingCode: 'SOURCE_INDEX_MISMATCH'})
  if (ui.source_index_sha256 !== EXPECTED.sourceIndexSha256 || sha256(indexData) !== EXPECTED.sourceIndexSha256) {
    fail('SOURCE_INDEX_MISMATCH', `Visual source index SHA-256 must be ${EXPECTED.sourceIndexSha256}; found ${ui.source_index_sha256} / ${sha256(indexData)}.`)
  }
  let index
  try { index = JSON.parse(indexData.toString('utf8')) } catch { fail('SOURCE_INDEX_MISMATCH', 'Visual source index is not valid JSON.') }
  if (!index || index.schema !== 'aaos.visual-source-index/v1' || index.decision !== EXPECTED.supersession || index.baseline_commit !== EXPECTED.baselineCommit) {
    fail('SOURCE_INDEX_MISMATCH', `Visual source index must be aaos.visual-source-index/v1 ${EXPECTED.supersession} baseline ${EXPECTED.baselineCommit}.`)
  }
  const source = index.primary_source ?? {}
  if (source.entry !== ui.entry) fail('SOURCE_INDEX_MISMATCH', `Visual source index entry must match authority entry ${EXPECTED.entry}.`)
  const wallpaper = source.approved_wallpaper ?? {}
  if (wallpaper.path !== ui.visual_input || wallpaper.path !== EXPECTED.visualInput
      || wallpaper.sha256 !== ui.visual_input_sha256 || wallpaper.sha256 !== EXPECTED.visualInputSha256
      || wallpaper.bytes !== ui.visual_input_bytes || wallpaper.bytes !== EXPECTED.visualInputBytes
      || wallpaper.width !== EXPECTED.visualInputWidth || wallpaper.height !== EXPECTED.visualInputHeight) {
    fail('SOURCE_INDEX_MISMATCH', `Visual source index approved_wallpaper must match authority visual_input ${EXPECTED.visualInput} (${EXPECTED.visualInputSha256}, ${EXPECTED.visualInputBytes} bytes, ${EXPECTED.visualInputWidth}x${EXPECTED.visualInputHeight}).`)
  }
  const visualInput = readPinned(root, EXPECTED.visualInput, {what: 'approved visual input', invalidCode: 'VISUAL_INPUT_MISMATCH', missingCode: 'VISUAL_INPUT_MISMATCH'})
  if (visualInput.length !== EXPECTED.visualInputBytes || sha256(visualInput) !== EXPECTED.visualInputSha256) {
    fail('VISUAL_INPUT_MISMATCH', `Approved visual input must be ${EXPECTED.visualInputBytes} bytes SHA-256 ${EXPECTED.visualInputSha256}; found ${visualInput.length} bytes ${sha256(visualInput)}.`)
  }
  const dims = pngSize(visualInput)
  if (!dims || dims[0] !== EXPECTED.visualInputWidth || dims[1] !== EXPECTED.visualInputHeight) {
    fail('VISUAL_INPUT_MISMATCH', `Approved visual input must be the ${EXPECTED.visualInputWidth}x${EXPECTED.visualInputHeight} PNG bound by SUP-044.`)
  }

  // Shared brand: index descriptor, pinned hash and actual bytes must agree.
  const lockup = source.silver_brand?.lockup ?? {}
  if (['path', 'bytes', 'sha256'].some(key => lockup[key] !== EXPECTED.brandRender[key])) {
    fail('BRAND_MISMATCH', 'The visual source index must identify the supplied silver lockup.')
  }
  const brandDescriptor = source.silver_brand?.app_icon ?? {}
  if (brandDescriptor.path !== EXPECTED.brand || brandDescriptor.bytes !== EXPECTED.brandBytes || brandDescriptor.sha256 !== EXPECTED.brandSha256) {
    fail('BRAND_MISMATCH', `Visual source index silver_brand.app_icon must be ${EXPECTED.brand} (${EXPECTED.brandBytes} bytes, SHA-256 ${EXPECTED.brandSha256}).`)
  }
  const brand = readPinned(root, EXPECTED.brand, {what: 'approved shared brand mark', invalidCode: 'BRAND_MISMATCH', missingCode: 'BRAND_MISMATCH'})
  if (brand.length !== EXPECTED.brandBytes || sha256(brand) !== EXPECTED.brandSha256) {
    fail('BRAND_MISMATCH', `Approved shared brand mark must be ${EXPECTED.brandBytes} bytes SHA-256 ${EXPECTED.brandSha256}; found ${brand.length} bytes ${sha256(brand)}.`)
  }

  return {
    registry: EXPECTED.registry,
    decision: ui.decision,
    supersession: ui.supersession,
    version: ui.version,
    entry: ui.entry,
    selected_overlay: selectedName,
    source_index_sha256: EXPECTED.sourceIndexSha256,
    visual_input: {path: EXPECTED.visualInput, bytes: EXPECTED.visualInputBytes, sha256: EXPECTED.visualInputSha256, width: dims[0], height: dims[1]},
    brand: {path: EXPECTED.brand, bytes: EXPECTED.brandBytes, sha256: EXPECTED.brandSha256, media_type: EXPECTED.brandMediaType},
  }
}

/**
 * Verify the DOT/MUSE mobile asset manifest against the accepted authority.
 * Returns {manifest, brand, visuals, missing}. `missing` lists required slots
 * that are not yet provided; present entries are always fully verified first.
 * Unknown slots, unsafe paths, size/hash/format mismatches throw immediately.
 */
export function verifyManifest(designRoot, authority) {
  const root = resolve(designRoot)
  const manifest = readJson(root, EXPECTED.manifest, 'MANIFEST_UNREADABLE', 'mobile asset manifest')
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
      || manifest.schema !== EXPECTED.manifestSchema || manifest.contract !== EXPECTED.contract) {
    fail('MANIFEST_SCHEMA_INVALID', `Mobile asset manifest must use schema ${EXPECTED.manifestSchema} and contract ${EXPECTED.contract}.`)
  }
  const pin = manifest.authority ?? {}
  if (pin.registry !== authority.registry || pin.decision !== authority.decision
      || pin.supersession !== authority.supersession || pin.version !== authority.version) {
    fail('MANIFEST_AUTHORITY_MISMATCH',
      `Mobile asset manifest is pinned to ${JSON.stringify([pin.registry, pin.decision, pin.supersession, pin.version])}; current authority is ${JSON.stringify([authority.registry, authority.decision, authority.supersession, authority.version])}.`)
  }

  const brand = manifest.brand ?? {}
  if (brand.url !== EXPECTED.brandUrl || brand.path !== authority.brand.path
      || brand.bytes !== authority.brand.bytes || brand.sha256 !== authority.brand.sha256
      || brand.media_type !== EXPECTED.brandMediaType) {
    fail('MANIFEST_BRAND_MISMATCH',
      `Manifest brand must be the shared ${EXPECTED.brandUrl} (${authority.brand.path}, ${authority.brand.bytes} bytes, SHA-256 ${authority.brand.sha256}, ${EXPECTED.brandMediaType}) bound by the current authority; found ${JSON.stringify(brand)}.`)
  }
  const brandData = readPinned(root, brand.path, {what: 'manifest shared brand mark', invalidCode: 'MANIFEST_BRAND_MISMATCH', missingCode: 'MANIFEST_BRAND_MISMATCH'})
  if (brandData.length !== brand.bytes || sha256(brandData) !== brand.sha256) {
    fail('MANIFEST_BRAND_MISMATCH', `Manifest shared brand mark bytes no longer match ${brand.bytes} bytes SHA-256 ${brand.sha256}.`)
  }

  // Keep the authoring SVG verified independently of the small glass PNG.
  const render = EXPECTED.brandRender
  if (!brand.render || Object.entries(render).some(([key, value]) => brand.render[key] !== value)) {
    fail('MANIFEST_BRAND_MISMATCH', 'The glass brand image in the manifest does not match the shared PNG.')
  }
  const renderData = readPinned(root, render.path, {what: 'glass brand mark', invalidCode: 'MANIFEST_BRAND_MISMATCH', missingCode: 'MANIFEST_BRAND_MISMATCH'})
  if (renderData.length !== render.bytes || sha256(renderData) !== render.sha256) {
    fail('MANIFEST_BRAND_MISMATCH', 'Shared glass brand mark does not match the pinned transparent PNG.')
  }

  if (!Array.isArray(manifest.visuals)) {
    fail('MANIFEST_SCHEMA_INVALID', 'manifest.visuals must be an array (empty until DOT/MUSE supplies the seven mobile visuals).')
  }
  const visuals = new Map()
  const seen = new Set()
  for (const [index, entry] of manifest.visuals.entries()) {
    const where = `manifest.visuals[${index}]`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail('MANIFEST_VISUAL_INVALID', `${where} must be an object.`)
    const key = entry.key
    if (typeof key !== 'string' || !Object.hasOwn(VISUAL_SLOTS, key)) {
      fail('MANIFEST_VISUAL_INVALID', `${where} has unknown key ${JSON.stringify(key)}; required keys: ${REQUIRED_VISUALS.join(', ')}.`)
    }
    if (seen.has(key)) fail('MANIFEST_VISUAL_INVALID', `${where} duplicates required key ${key}.`)
    seen.add(key)
    const slot = VISUAL_SLOTS[key]
    if (entry.url !== slot.url || entry.media_type !== EXPECTED.visualMediaType) {
      fail('MANIFEST_VISUAL_INVALID', `${where} (${key}) must use url ${slot.url} and media_type ${EXPECTED.visualMediaType}.`)
    }
    if (typeof entry.path !== 'string' || !entry.path.startsWith(EXPECTED.visualPrefix)) {
      fail('MANIFEST_VISUAL_PATH_INVALID', `${where} (${key}) path must be a DOT/MUSE file under ${EXPECTED.visualPrefix}; old r6, archive or provider paths are not accepted: ${JSON.stringify(entry.path)}.`)
    }
    assertRelative(entry.path, 'MANIFEST_VISUAL_PATH_INVALID', `${where} (${key}) path`)
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) fail('MANIFEST_VISUAL_INVALID', `${where} (${key}) bytes must be a positive integer.`)
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) fail('MANIFEST_VISUAL_INVALID', `${where} (${key}) sha256 must be 64 lowercase hex characters.`)
    const data = readPinned(root, entry.path, {what: `${where} (${key}) mobile visual`, invalidCode: 'MANIFEST_VISUAL_INVALID', missingCode: 'MANIFEST_VISUAL_MISSING', under: EXPECTED.visualPrefix})
    if (data.length !== entry.bytes) fail('MANIFEST_VISUAL_SIZE_MISMATCH', `${where} (${key}) ${entry.path}: manifest says ${entry.bytes} bytes, file has ${data.length}.`)
    if (sha256(data) !== entry.sha256) fail('MANIFEST_VISUAL_HASH_MISMATCH', `${where} (${key}) ${entry.path}: SHA-256 does not match manifest ${entry.sha256}.`)
    if (Object.hasOwn(RETIRED_R6_SHA256, entry.sha256)) {
      fail('MANIFEST_VISUAL_RETIRED',
        `${where} (${key}) ${entry.path}: bytes are the retired SUP-042/r6 ${RETIRED_R6_SHA256[entry.sha256]} artwork. ` +
        'Copying old r6/tide bytes into mobile/assets/ does not make them current SUP-044 mobile visuals; DOT/MUSE must supply the mobile adaptation.')
    }
    if (!isWebp(data)) fail('MANIFEST_VISUAL_FORMAT_INVALID', `${where} (${key}) ${entry.path}: not a RIFF/WEBP image.`)
    visuals.set(key, {key, url: slot.url, path: entry.path, bytes: entry.bytes, sha256: entry.sha256, data})
  }
  const missing = REQUIRED_VISUALS.filter(key => !seen.has(key))
  return {
    manifest,
    brand: {url: EXPECTED.brandUrl, path: brand.path, bytes: brand.bytes, sha256: brand.sha256, media_type: EXPECTED.brandMediaType, data: brandData, render: {...render, data: renderData}},
    visuals,
    missing,
  }
}

/**
 * Verify the authority and manifest, then build the complete loopback route
 * table. Fails closed when any DOT/MUSE visual slot is still missing. Only the
 * shared brand, contract-listed visuals and fixed mobile application files are
 * ever placed in the table; requests for anything else get 404 from server.mjs.
 */
export function verifiedNoticeRoute(data) {
  if (!Buffer.isBuffer(data) || sha256(data)!=='a0c89e3ca485a98381817bc05bb4124bb28669ef700e547b0cb0e5314bf88bfe')
    fail('MOBILE_NOTICE_HASH_MISMATCH','Mobile NOTICE.txt does not match the reviewed license digest.')
  return ['text/plain; charset=utf-8', data]
}

export function buildRoutes({designRoot, mobileDir}) {
  if (!mobileDir) throw new Error('mobileDir is required')
  const root = resolve(designRoot ?? join(mobileDir, '..'))
  const codeDir = resolve(mobileDir)
  const authority = verifyAuthority(root)
  const manifest = verifyManifest(root, authority)
  if (manifest.missing.length) {
    fail('MOBILE_VISUALS_PENDING',
      `${manifest.missing.length}/${REQUIRED_VISUALS.length} DOT/MUSE mobile visual slots are not in ${EXPECTED.manifest}: ${manifest.missing.join(', ')}. ` +
      `Fill the hash-verified slots per ${EXPECTED.contract}; SUP-042/r6 archive assets and placeholders are not used.`)
  }

  const routes = new Map()
  routes.set(EXPECTED.brandUrl, [EXPECTED.brandMediaType, manifest.brand.data])
  routes.set(EXPECTED.brandRender.url, [EXPECTED.brandRender.media_type, manifest.brand.render.data])
  for(const icon of INSTALL_ICONS)
    routes.set(icon.url,verifiedInstallIconRoute(icon,readPinned(codeDir,icon.file,{
      what:'pinned install icon',invalidCode:'INSTALL_ICON_MISMATCH',missingCode:'INSTALL_ICON_MISMATCH'})))
  for (const [url,asset] of distributedVisualRoutes(manifest))routes.set(url,asset)
  const readCode = (rel, what) => {
    try {
      const file = join(codeDir, rel)
      if (!statSync(file).isFile()) fail('CODE_ASSET_UNREADABLE', `${what}: not a regular file: mobile/${rel}`)
      return readFileSync(file)
    } catch (error) {
      if (error instanceof AssetContractError) throw error
      fail('CODE_ASSET_UNREADABLE', `${what}: cannot read mobile/${rel}: ${error.code || error.message}`)
    }
  }
  const add = (url, type, rel) => routes.set(url, [type, readCode(rel, url)])
  add('/', 'text/html; charset=utf-8', 'index.html')
  add('/app.css', 'text/css', 'app.css')
  routes.set('/app.webmanifest',verifiedInstallManifest(readCode('app.webmanifest','/app.webmanifest')))
  add('/app.js', 'text/javascript', 'app.js')
  add('/exchange.js', 'text/javascript', 'exchange.js')
  routes.set('/NOTICE.txt', verifiedNoticeRoute(readCode('NOTICE.txt', '/NOTICE.txt')))
  const sw = readCode('sw.js', '/sw.js')
  routes.set('/sw.js', ['text/javascript', sw])
  // Both desktop/worker use PDF.js's upstream compatibility build. The locked
  // modern build requires Map.getOrInsertComputed, absent in Chromium 141.
  // Keep fixed routes and cache hashing; no bespoke prototype shims.
  add('/pdf.mjs', 'text/javascript', 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')
  add('/pdf.worker.mjs', 'text/javascript', 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')

  // Cache version follows every verified route byte (as before), so a changed
  // brand/visual/code asset invalidates the old service-worker cache.
  const build = createHash('sha256')
  for (const [, data] of routes.values()) build.update(data)
  const swVersion = 'aaos-mobile-' + build.digest('hex').slice(0, 16)
  routes.set('/sw.js', ['text/javascript', Buffer.from(sw.toString().replace('aaos-mobile-v1', swVersion))])

  return {
    routes,
    build: swVersion,
    authority,
    manifest: {
      schema: manifest.manifest.schema,
      brand: {url: manifest.brand.url, path: manifest.brand.path, bytes: manifest.brand.bytes, sha256: manifest.brand.sha256, media_type: manifest.brand.media_type, render: EXPECTED.brandRender},
      visuals: REQUIRED_VISUALS.map(key => {
        const visual = manifest.visuals.get(key)
        return {key, url: visual.url, path: visual.path, bytes: visual.bytes, sha256: visual.sha256}
      }),
    },
  }
}
