<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import AiProviderIcon from '@/components/AiProviderIcon.vue'
import BIcon from '@/components/BIcon.vue'
import FormField from '@/components/FormField.vue'
import LoadingDots from '@/components/LoadingDots.vue'
import SettingsGroup from '@/components/SettingsGroup.vue'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AiError, listModels, pick } from '@/lib/ai'
import { SAMPLE_PROMPT } from '@/lib/engine'
import type { TestReply } from '@/lib/messages'
import { PROVIDERS, customAllowed, customOrigin, fallbackModels, keyHint, modelHint, normalizeBaseUrl, originOf, provider as providerOf, type Effort, type ModelInfo, type ProviderId } from '@/lib/providers'
import { effortKey, type Settings } from '@/lib/settings'

/**
 * Settings → AI, the way Pomorio's is (Settings → AI): the AI platform as a dropdown with its logo, the API key (checked with the
 * platform before it is saved), the model from the list THAT KEY can use, and the reasoning effort the chosen model takes.
 * "Other provider" is any OpenAI-compatible endpoint: its address, an optional key and a model id typed by hand. Keys are
 * kept per platform, so switching back needs no re-typing. A test sends a sample through the saved setup, end to end.
 */
const props = defineProps<{ settings: Settings }>()
const emit = defineEmits<{ change: [patch: (s: Settings) => void] }>()
const { t } = useI18n()

const selected = ref<ProviderId>(props.settings.provider)
const key = ref('')
const showKey = ref(false)
const saving = ref(false)
const keyError = ref<string | null>(null)
const endpoint = ref(props.settings.endpoint)
const customModel = ref(props.settings.models.custom ?? '')
const models = ref<ModelInfo[]>([])
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)
const confirming = ref(false)

const p = computed(() => providerOf(selected.value))
const isCustom = computed(() => selected.value === 'custom')
const hasKey = computed(() => !!props.settings.keys[selected.value])
/** The selected platform is the one in use (with a saved key / endpoint) */
const active = computed(() => props.settings.provider === selected.value && (isCustom.value ? !!props.settings.endpoint : hasKey.value))
const configured = (id: ProviderId) => (id === 'custom' ? !!props.settings.endpoint : !!props.settings.keys[id])
const savedModel = computed(() => props.settings.models[selected.value])
const model = computed(() => models.value.find((m) => m.id === savedModel.value))
const efforts = computed<Effort[]>(() => model.value?.efforts ?? [])
const effort = computed(() => props.settings.efforts[effortKey(selected.value, savedModel.value ?? '')])
const providerLabel = (id: string) => (id === 'custom' ? t('settings.customLabel') : providerOf(id as ProviderId).label)
const host = (url: string) => { try { return new URL(url).host } catch { return url } }

/** What a failed provider call says in words (settings.errors.*) */
const errorText = (err: unknown) => t(`settings.errors.${err instanceof AiError ? err.code : 'failed'}`) + (err instanceof AiError && err.detail ? ` (${err.detail})` : '')

// The platform shown is the one in use until the user picks another
watch(() => props.settings.provider, (id) => { selected.value = id })
watch(selected, () => {
  key.value = ''
  keyError.value = null
  testResult.value = null
  endpoint.value = props.settings.endpoint
  customModel.value = props.settings.models.custom ?? ''
  void loadModels()
})

/** The models this key can use, asked from the platform each time the page opens (as Pomorio's is); when the list cannot be
 *  fetched (offline, permission not given yet) the platform's known models and the saved choice stand in. The saved model that
 *  the key no longer has is switched for the platform's best, as Pomorio does. */
async function loadModels() {
  const id = selected.value
  if (!configured(id)) {
    models.value = fallbackModels(id, props.settings.models[id])
    return
  }
  models.value = fallbackModels(id, props.settings.models[id])
  try {
    const listed = await listModels({ provider: id, key: props.settings.keys[id] ?? '', base: id === 'custom' ? props.settings.endpoint : '' })
    if (selected.value !== id) return
    if (!listed.length) return // an endpoint that lists none: the typed id stands
    models.value = listed
    const best = pick(id, listed, props.settings.models[id])
    if (best && best !== props.settings.models[id]) emit('change', (s) => { s.models[id] = best })
  } catch { /* offline or not allowed yet: the fallback list stays */ }
}
onMounted(() => void loadModels())

/** Chrome asks the person once, from this click, for the platform's host; nothing is sent anywhere before that */
async function allowed(origin: string): Promise<boolean> {
  try {
    return await chrome.permissions.request({ origins: [origin] })
  } catch {
    return false
  }
}

async function save() {
  if (saving.value) return
  keyError.value = null
  const id = selected.value
  const typed = key.value.trim()
  let base = ''
  let modelId = ''
  if (id === 'custom') {
    const url = normalizeBaseUrl(endpoint.value)
    if (!url || !customAllowed(url)) return void (keyError.value = t('settings.errors.badUrl'))
    if (!customModel.value.trim()) return void (keyError.value = t('settings.errors.needModel'))
    base = url
    modelId = customModel.value.trim()
  } else if (typed.length < 8) {
    return void (keyError.value = t('settings.errors.short'))
  }
  const origin = id === 'custom' ? customOrigin(base) : originOf(p.value)
  saving.value = true
  try {
    if (!(await allowed(origin))) { // the first await of the click: Chrome's prompt needs the gesture
      keyError.value = t('settings.permissionDenied', { host: host(origin.replace('/*', '')) })
      return
    }
    const apiKey = id === 'custom' ? (typed || (props.settings.endpoint === base ? props.settings.keys.custom ?? '' : '')) : typed
    let listed: ModelInfo[]
    try {
      listed = await listModels({ provider: id, key: apiKey, base }) // a wrong key is refused here, not on first use
    } catch (err) {
      keyError.value = errorText(err)
      return
    }
    const chosen = id === 'custom' ? modelId : pick(id, listed, props.settings.models[id])
    if (!chosen) return void (keyError.value = t('settings.errors.model'))
    emit('change', (s) => {
      s.provider = id
      if (apiKey) s.keys[id] = apiKey
      else delete s.keys[id]
      s.models[id] = chosen
      if (id === 'custom') s.endpoint = base
    })
    models.value = listed.length ? listed : fallbackModels(id, chosen)
    key.value = ''
    showKey.value = false
    toast.success(t('settings.saved', { provider: providerLabel(id) }))
  } finally {
    saving.value = false
  }
}

/** Another platform from the dropdown: one that already has its key is in use at once; one without waits for its key */
function choose(value: unknown) {
  if (typeof value !== 'string') return
  const id = value as ProviderId
  selected.value = id
  if (configured(id) && props.settings.provider !== id) emit('change', (s) => { s.provider = id })
}

function setModel(value: unknown) {
  const id = selected.value
  if (typeof value === 'string' && value !== props.settings.models[id]) emit('change', (s) => { s.models[id] = value })
}

function setEffort(value: unknown) {
  const id = selected.value
  const k = effortKey(id, savedModel.value ?? '')
  emit('change', (s) => { if (value === 'default') delete s.efforts[k]; else s.efforts[k] = value as Effort })
}

function removeKey() {
  const id = selected.value
  emit('change', (s) => { delete s.keys[id] })
  key.value = ''
  toast.success(t('settings.removed'))
}

async function runTest() {
  if (testing.value) return
  testing.value = true
  testResult.value = null
  try {
    const reply = (await chrome.runtime.sendMessage({ type: 'frizz:test' })) as TestReply | null
    if (!reply) testResult.value = { ok: false, text: t('settings.testFailed', { reason: t('settings.errors.failed') }) }
    else if (!reply.ok) {
      testResult.value = { ok: false, text: reply.code === 'unconfigured' ? t('settings.testNoKey') : t('settings.testFailed', { reason: `${t(`settings.errors.${reply.code}`)}${reply.detail ? ` (${reply.detail})` : ''} — ${reply.model}, ${reply.ms} ms` }) }
    } else if (reply.kind === 'rewrite') testResult.value = { ok: true, text: t('settings.testRewrote', { model: reply.model, ms: reply.ms, from: SAMPLE_PROMPT, to: reply.text }) }
    else if (reply.kind === 'keep') testResult.value = { ok: true, text: t('settings.testKeep', { model: reply.model, ms: reply.ms }) }
    else testResult.value = { ok: false, text: t('settings.testInvalid', { model: reply.model, ms: reply.ms }) }
  } catch {
    testResult.value = { ok: false, text: t('settings.testFailed', { reason: t('settings.errors.failed') }) }
  } finally {
    testing.value = false
  }
}

const canSave = computed(() => (isCustom.value ? !!endpoint.value.trim() && !!customModel.value.trim() : !!key.value.trim()))
const customDirty = computed(() => !active.value || normalizeBaseUrl(endpoint.value) !== props.settings.endpoint || customModel.value.trim() !== props.settings.models.custom || !!key.value.trim())
const testable = computed(() => configured(props.settings.provider) && (props.settings.provider !== 'custom' || !!props.settings.models.custom))
</script>

<template>
  <div class="contents" data-ai-settings>
    <SettingsGroup :title="t('settings.provider')" :hint="t('settings.providerHint')" data-section="provider">
      <Select :model-value="selected" @update:model-value="choose">
        <!-- The logo too: SelectValue's slot (kept, the list positions itself on it) instead of its plain text -->
        <SelectTrigger class="w-full sm:max-w-md" data-ai-provider>
          <SelectValue>
            <span class="flex min-w-0 items-center gap-2">
              <AiProviderIcon :provider="selected" class="text-base" /><span class="truncate">{{ providerLabel(selected) }}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="o in PROVIDERS" :key="o.id" :value="o.id" :data-ai-provider-option="o.id">
            <AiProviderIcon :provider="o.id" class="text-base" />{{ providerLabel(o.id) }}
            <span v-if="settings.provider === o.id && configured(o.id)" class="text-xs text-success">· {{ t('settings.inUse') }}</span>
          </SelectItem>
        </SelectContent>
      </Select>
      <p v-if="selected === 'glm' || selected === 'qwen'" class="text-xs text-muted-foreground" data-ai-provider-hint>{{ t(`settings.${selected}Hint`) }}</p>
    </SettingsGroup>

    <SettingsGroup :title="isCustom ? t('settings.customTitle') : t('settings.key')" :hint="isCustom ? t('settings.customHint') : t('settings.keyHint')">
      <p v-if="active" class="flex flex-wrap items-center gap-2 text-sm" data-ai-key-status>
        <BIcon name="check-circle-fill" class="text-success" />
        <template v-if="isCustom">{{ t('settings.customSaved', { host: host(settings.endpoint), model: savedModel ?? '' }) }}</template>
        <template v-else>{{ t('settings.keySaved', { hint: keyHint(settings.keys[selected] ?? '') }) }}</template>
        <Button v-if="hasKey" variant="outline" size="sm" class="text-destructive hover:text-destructive" data-ai-key-remove @click="confirming = true">
          <BIcon name="trash3" />{{ t('settings.remove') }}
        </Button>
      </p>
      <p v-else-if="configured(settings.provider)" class="text-xs text-warning" data-ai-switch-note>
        {{ t(isCustom ? 'settings.switchNoteCustom' : 'settings.switchNote', { current: providerLabel(settings.provider), next: providerLabel(selected) }) }}
      </p>
      <form class="grid gap-3 sm:max-w-md" novalidate @submit.prevent="save">
        <FormField v-if="isCustom" id="ai-base-url" :label="t('settings.endpoint')" :hint="t('settings.endpointHint')">
          <Input id="ai-base-url" v-model="endpoint" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://openrouter.ai/api/v1" data-ai-base-url @input="keyError = null" />
        </FormField>
        <FormField
          id="ai-key"
          :label="isCustom ? t('settings.keyOptional') : active ? t('settings.replaceKey') : t('settings.keyLabel', { provider: providerLabel(selected) })"
          :hint="isCustom ? (hasKey ? t('settings.keyKeep', { hint: keyHint(settings.keys[selected] ?? '') }) : t('settings.keyOptionalHint')) : undefined"
          :error="isCustom ? undefined : keyError"
        >
          <div class="flex gap-2">
            <!-- Masked; the eye shows it while checking a paste -->
            <InputGroup class="flex-1">
              <InputGroupAddon><AiProviderIcon :provider="selected" class="text-base" /></InputGroupAddon>
              <InputGroupInput id="ai-key" v-model="key" :type="showKey ? 'text' : 'password'" autocomplete="off" spellcheck="false" :placeholder="p.keyPlaceholder" :aria-invalid="!isCustom && !!keyError" data-ai-key @input="keyError = null" />
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" type="button" :aria-label="showKey ? t('settings.keyHide') : t('settings.keyShow')" :aria-pressed="showKey" @click="showKey = !showKey">
                  <BIcon :name="showKey ? 'eye-slash' : 'eye'" />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            <Button v-if="!isCustom" type="submit" :disabled="!canSave || saving" data-ai-key-save><LoadingDots v-if="saving" />{{ t('settings.save') }}</Button>
          </div>
        </FormField>
        <!-- Other provider: the model id, typed (the endpoint's list, if any, as suggestions) -->
        <FormField v-if="isCustom" id="ai-custom-model" :label="t('settings.modelId')" :hint="t('settings.modelIdHint')" :error="keyError">
          <div class="flex gap-2">
            <Input id="ai-custom-model" v-model="customModel" list="ai-custom-models" autocomplete="off" spellcheck="false" placeholder="meta-llama/llama-3.3-70b-instruct" class="flex-1" data-ai-custom-model @input="keyError = null" />
            <datalist id="ai-custom-models"><option v-for="m in active ? models : []" :key="m.id" :value="m.id" /></datalist>
            <Button type="submit" :disabled="!canSave || !customDirty || saving" data-ai-key-save><LoadingDots v-if="saving" />{{ t('settings.save') }}</Button>
          </div>
        </FormField>
        <p v-if="!isCustom" class="text-xs text-muted-foreground">
          <a :href="p.keyUrl" target="_blank" rel="noopener noreferrer" class="font-medium text-primary hover:underline" data-ai-key-link>{{ t('settings.getKey', { provider: providerLabel(selected) }) }}</a>
          · {{ t('settings.billing') }}
        </p>
      </form>
    </SettingsGroup>

    <SettingsGroup v-if="!isCustom" :title="t('settings.model')" :hint="t('settings.modelHint')">
      <Select :model-value="active ? savedModel : undefined" :disabled="!active" @update:model-value="setModel">
        <SelectTrigger class="w-full sm:max-w-md" data-ai-model>
          <SelectValue :placeholder="t('settings.modelAfterKey')">
            <span v-if="active && savedModel" class="flex min-w-0 items-center gap-2">
              <AiProviderIcon :provider="selected" class="text-sm" />
              <span class="truncate">{{ model?.label ?? savedModel }}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="m in models" :key="m.id" :value="m.id">
            <AiProviderIcon :provider="selected" class="text-sm" />{{ m.label }}<span v-if="modelHint(m.id)" class="text-muted-foreground"> · {{ t(`settings.hints.${modelHint(m.id)}`) }}</span>
          </SelectItem>
        </SelectContent>
      </Select>
    </SettingsGroup>

    <SettingsGroup v-if="active && efforts.length" :title="t('settings.effort')" :hint="t('settings.effortHint')">
      <Select :model-value="effort ?? 'default'" @update:model-value="setEffort">
        <SelectTrigger class="w-full sm:max-w-md" data-ai-effort><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="default">{{ t('settings.effortDefault') }}</SelectItem>
          <SelectItem v-for="e in efforts" :key="e" :value="e">{{ t(`settings.efforts.${e}`) }}</SelectItem>
        </SelectContent>
      </Select>
    </SettingsGroup>

    <SettingsGroup :title="t('settings.testTitle')" :hint="t('settings.testHint')" data-section="test">
      <div class="grid gap-2 sm:max-w-md">
        <Button variant="outline" class="justify-self-start" :disabled="testing || !testable" data-ai-test @click="runTest">
          <LoadingDots v-if="testing" :size="14" /><BIcon v-else name="lightning-charge" />{{ t('settings.test') }}
        </Button>
        <p v-if="!testable" class="text-xs text-muted-foreground">{{ t('settings.testNoKey') }}</p>
        <p v-if="testResult" class="flex items-start gap-2 text-sm break-words" :class="testResult.ok ? 'text-foreground' : 'text-destructive'" role="status" data-ai-test-result>
          <BIcon :name="testResult.ok ? 'check-circle-fill' : 'x-circle-fill'" class="mt-0.5 shrink-0" :class="testResult.ok ? 'text-success' : ''" /><span>{{ testResult.text }}</span>
        </p>
      </div>
    </SettingsGroup>

    <SettingsGroup :title="t('settings.privacy')" :hint="t('settings.privacyHint')" />

    <AlertDialog v-model:open="confirming">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t('settings.removeTitle') }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t('settings.removeHint') }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t('settings.cancel') }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" data-confirm-remove @click="removeKey">{{ t('settings.remove') }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
