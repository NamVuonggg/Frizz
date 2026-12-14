<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import BIcon from '@/components/BIcon.vue'
import LoadingDots from '@/components/LoadingDots.vue'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AiError } from '@/lib/ai'
import { SAMPLE_PROMPT, rewritePrompt } from '@/lib/engine'
import { defaultModel, originOf, type Provider } from '@/lib/providers'
import type { UiLanguage } from '@/lib/settings'

/** One provider inside the providers card: whether it is the one in use, its key (saved after Chrome allows its host), its
 *  model, and a test of the whole path. Results are toasts; nothing is shown inline. */
const props = defineProps<{ provider: Provider; apiKey: string; model: string | undefined; active: boolean; lang: UiLanguage }>()
const emit = defineEmits<{ use: []; saveKey: [key: string]; removeKey: []; setModel: [model: string] }>()
const { t } = useI18n()

const OTHER = '__other__'
const draft = ref(props.apiKey)
const showKey = ref(false)
const testing = ref(false)
const confirming = ref(false)

const model = computed(() => props.model ?? defaultModel(props.provider.id))
const known = computed(() => props.provider.models.some((m) => m.id === model.value))
const picked = ref(known.value ? model.value : OTHER)
const custom = ref(known.value ? '' : model.value)

watch(() => props.apiKey, (key) => { draft.value = key })
watch(model, (value) => {
  picked.value = props.provider.models.some((m) => m.id === value) ? value : OTHER
  if (picked.value === OTHER) custom.value = value
})

const host = computed(() => new URL(props.provider.base).host)

/** Chrome asks the person once, from this click, for the provider's host; nothing is sent anywhere before that */
async function allowed(): Promise<boolean> {
  const ok = await chrome.permissions.request({ origins: [originOf(props.provider)] })
  if (!ok) toast.error(t('settings.permissionDenied', { host: host.value }))
  return ok
}

async function saveKey() {
  const key = draft.value.trim()
  if (!key) return
  if (!(await allowed())) return
  emit('saveKey', key)
  toast.success(t('settings.keySaved', { name: props.provider.name }))
}

function removeKey() {
  draft.value = ''
  emit('removeKey')
  toast.success(t('settings.keyRemoved', { name: props.provider.name }))
}

function pick(value: unknown) {
  if (typeof value !== 'string') return
  picked.value = value
  if (value !== OTHER) emit('setModel', value)
}

function commitCustom() {
  const value = custom.value.trim()
  if (value) emit('setModel', value)
}

async function test() {
  const key = draft.value.trim()
  if (!key) {
    toast.error(t('settings.testNoKey'))
    return
  }
  if (!(await allowed())) return
  testing.value = true
  try {
    const outcome = await rewritePrompt({ provider: props.provider.id, key, model: model.value }, SAMPLE_PROMPT, props.lang)
    if (outcome.kind === 'rewrite') toast.success(t('settings.testOk', { from: SAMPLE_PROMPT, to: outcome.text }))
    else if (outcome.kind === 'keep') toast.success(t('settings.testKeep'))
    else toast.error(t('settings.testInvalid'))
  } catch (err) {
    const code = err instanceof AiError ? err.code : 'failed'
    const codes = ['key', 'model', 'network', 'rate', 'timeout', 'refused', 'failed']
    toast.error(t(`err.${codes.includes(code) ? code : 'failed'}`))
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <div class="grid gap-3 p-4" :data-provider="provider.id" :data-active="active">
    <div class="flex items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-2">
        <h3 class="truncate text-sm font-medium">{{ provider.name }}</h3>
        <span class="text-xs text-muted-foreground">{{ apiKey ? t('settings.keySet') : t('settings.keyNone') }}</span>
      </div>
      <span v-if="active" class="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground" data-active-badge><BIcon name="check2" />{{ t('settings.active') }}</span>
      <Button v-else variant="outline" size="sm" data-use @click="emit('use')">{{ t('settings.use') }}</Button>
    </div>

    <div class="grid gap-1.5">
      <div class="flex items-center justify-between gap-3">
        <Label :for="`key-${provider.id}`">{{ t('settings.key') }}</Label>
        <a :href="provider.keyUrl" target="_blank" rel="noreferrer" class="text-xs text-primary underline-offset-4 hover:underline">{{ t('settings.keyGet') }}</a>
      </div>
      <div class="flex gap-2">
        <Input :id="`key-${provider.id}`" v-model="draft" :type="showKey ? 'text' : 'password'" :placeholder="provider.keyPlaceholder" autocomplete="off" spellcheck="false" class="font-mono" @keydown.enter="saveKey" />
        <Button variant="outline" size="icon" :aria-label="showKey ? t('settings.keyHide') : t('settings.keyShow')" @click="showKey = !showKey"><BIcon :name="showKey ? 'eye-slash' : 'eye'" /></Button>
      </div>
    </div>

    <div class="grid gap-1.5">
      <Label>{{ t('settings.model') }}</Label>
      <div class="flex flex-wrap gap-2">
        <Select :model-value="picked" @update:model-value="pick">
          <SelectTrigger class="min-w-56" :aria-label="t('settings.model')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="m in provider.models" :key="m.id" :value="m.id">{{ m.id }} <span class="text-muted-foreground">· {{ t(`settings.hints.${m.hint}`) }}</span></SelectItem>
            <SelectItem :value="OTHER">{{ t('settings.modelOther') }}</SelectItem>
          </SelectContent>
        </Select>
        <Input v-if="picked === OTHER" v-model="custom" :aria-label="t('settings.modelOtherLabel')" :placeholder="t('settings.modelOtherLabel')" class="min-w-56 flex-1 font-mono" spellcheck="false" @blur="commitCustom" @keydown.enter="commitCustom" />
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" :disabled="!draft.trim()" data-save @click="saveKey"><BIcon name="check-lg" />{{ t('settings.keySave') }}</Button>
      <Button variant="outline" size="sm" :disabled="testing || !draft.trim()" data-test @click="test">
        <LoadingDots v-if="testing" :size="14" /><BIcon v-else name="lightning-charge" />{{ t('settings.test') }}
      </Button>
      <Button v-if="apiKey" variant="destructive-ghost" size="sm" data-remove @click="confirming = true"><BIcon name="trash" />{{ t('settings.keyRemove') }}</Button>
    </div>

    <AlertDialog v-model:open="confirming">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t('settings.removeTitle', { name: provider.name }) }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t('settings.removeBody') }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t('settings.cancel') }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" data-confirm-remove @click="removeKey">{{ t('settings.keyRemove') }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
