// The manifest says what the code does: the content script runs on exactly the listed AI hosts, the extension asks for
// nothing else up front, and each provider's API host is an OPTIONAL permission (asked from the settings page).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { matchPatterns } = load('src/lib/sites.ts')
const { FIXED_ORIGINS, CUSTOM_ORIGINS } = load('src/lib/providers.ts')

const root = path.resolve(__dirname, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'))

test('the content script matches exactly the hosts of src/lib/sites.ts', () => {
  assert.equal(manifest.content_scripts.length, 1)
  assert.deepEqual([...manifest.content_scripts[0].matches].sort(), matchPatterns().sort())
  assert.equal(manifest.content_scripts[0].all_frames, false)
})

test('required permissions: storage, the side panel, and scripting only to reach the AI sites already open at install; no tabs, no activeTab', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['scripting', 'sidePanel', 'storage'])
  assert.deepEqual([...manifest.host_permissions].sort(), matchPatterns().sort(), 'the AI sites and nothing else: the same hosts the content script runs on')
})

test('the providers\' API hosts are optional permissions (one per platform), plus the typed "other" endpoint: https anywhere, or this computer', () => {
  assert.deepEqual([...manifest.optional_host_permissions].sort(), [...FIXED_ORIGINS, ...CUSTOM_ORIGINS].sort())
})

test('a clean MV3 package: worker, side panel (settings), icons that exist, strict CSP', () => {
  assert.equal(manifest.manifest_version, 3)
  assert.equal(manifest.background.service_worker, 'background.js')
  assert.equal(manifest.side_panel.default_path, 'sidepanel.html')
  assert.equal(manifest.options_ui, undefined, 'settings live in the side panel, not in a tab in the middle of the screen')
  assert.ok(fs.existsSync(path.join(root, 'sidepanel.html')))
  for (const file of Object.values(manifest.icons)) assert.ok(fs.existsSync(path.join(root, 'public', file)), file)
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/)
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe/)
})

test('the suggestion box\'s mascot pictures are web-accessible to the AI sites only, and exist', () => {
  assert.equal(manifest.web_accessible_resources.length, 1)
  const [war] = manifest.web_accessible_resources
  assert.deepEqual([...war.matches].sort(), matchPatterns().sort())
  assert.deepEqual(war.resources, ['mascot/still.webp'], 'the box shows one still frame, never an animation')
  for (const file of war.resources) assert.ok(fs.existsSync(path.join(root, 'public', file)), file)
})
