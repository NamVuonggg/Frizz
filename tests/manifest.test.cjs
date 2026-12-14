// The manifest says what the code does: the content script runs on exactly the listed AI hosts, the extension asks for
// nothing else up front, and each provider's API host is an OPTIONAL permission (asked from the settings page).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { matchPatterns } = load('src/lib/sites.ts')
const { PROVIDERS, originOf } = load('src/lib/providers.ts')

const root = path.resolve(__dirname, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'))

test('the content script matches exactly the hosts of src/lib/sites.ts', () => {
  assert.equal(manifest.content_scripts.length, 1)
  assert.deepEqual([...manifest.content_scripts[0].matches].sort(), matchPatterns().sort())
  assert.equal(manifest.content_scripts[0].all_frames, false)
})

test('only "storage" is required: no tabs, no activeTab, no scripting, no host permissions', () => {
  assert.deepEqual(manifest.permissions, ['storage'])
  assert.equal(manifest.host_permissions, undefined)
})

test('the providers\' API hosts are optional permissions, one per provider', () => {
  assert.deepEqual([...manifest.optional_host_permissions].sort(), PROVIDERS.map(originOf).sort())
})

test('a clean MV3 package: worker, options page, icons that exist, strict CSP', () => {
  assert.equal(manifest.manifest_version, 3)
  assert.equal(manifest.background.service_worker, 'background.js')
  assert.equal(manifest.options_ui.page, 'options.html')
  for (const file of Object.values(manifest.icons)) assert.ok(fs.existsSync(path.join(root, 'public', file)), file)
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/)
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe/)
})

test('the suggestion box\'s mascot pictures are web-accessible to the AI sites only, and exist', () => {
  assert.equal(manifest.web_accessible_resources.length, 1)
  const [war] = manifest.web_accessible_resources
  assert.deepEqual([...war.matches].sort(), matchPatterns().sort())
  for (const file of war.resources) assert.ok(fs.existsSync(path.join(root, 'public', file)), file)
})
