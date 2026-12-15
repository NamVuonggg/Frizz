// A fake AI site for the browser test: the composer is a REAL editor library, chosen by host name, the way the real sites
// differ. Each keeps its OWN copy of the text (its framework state) and only learns of changes from events: exactly the
// thing that makes `el.value = …` / `textContent = …` fail on the real sites. `window.fx` lets the test read that state.
import { EditorState } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { schema } from 'prosemirror-schema-basic'
import Quill from 'quill'
import { createEditor, $getRoot, $createParagraphNode } from 'lexical'
import { registerRichText } from '@lexical/rich-text'
import { createElement as h, useState } from 'react'
import { createRoot } from 'react-dom/client'

const KINDS: Record<string, string> = {
  'chatgpt.com': 'prosemirror', 'claude.ai': 'prosemirror', 'gemini.google.com': 'quill', 'www.perplexity.ai': 'lexical',
  'copilot.microsoft.com': 'react', 'chat.deepseek.com': 'textarea', 'grok.com': 'plain', 'poe.com': 'hostile',
}
const kind = KINDS[location.hostname] ?? 'plain'
const mount = document.getElementById('mount')!
const send = document.getElementById('send') as HTMLButtonElement
let text = '' // the framework's own copy of the prompt
const set = (value: string) => { text = value; send.disabled = !value.trim() }

const fx: Record<string, any> = { kind, text: () => text, sendEnabled: () => !send.disabled, submitted: [] as string[] }
;(window as any).fx = fx
send.addEventListener('click', () => { (window as any).fx.submitted.push(text) })

if (kind === 'prosemirror') {
  const create = (): EditorView => {
    const view: EditorView = new EditorView(mount, {
      state: EditorState.create({ schema }),
      attributes: { id: 'prompt-textarea' },
      dispatchTransaction(tr) {
        const state = view.state.apply(tr)
        view.updateState(state)
        set(state.doc.textBetween(0, state.doc.content.size, '\n'))
      },
    })
    return view
  }
  let view = create()
  // What the real sites do that a person's typing does not: they empty / replace the composer from code, with NO input event
  const empty = () => view.dispatch(view.state.tr.delete(0, view.state.doc.content.size))
  fx.send = () => { fx.submitted.push(text); empty() } // Enter pressed: the message goes, the composer is cleared
  fx.newChat = () => { history.pushState({}, '', `/c/${Math.random().toString(36).slice(2)}`); empty() } // a new conversation: another address, a clean composer
  fx.remount = () => { view.destroy(); mount.replaceChildren(); set(''); view = create() } // the site throws the composer away and builds a new one
} else if (kind === 'quill') {
  const wrap = document.createElement('rich-textarea')
  const target = document.createElement('div')
  wrap.append(target)
  mount.append(wrap)
  const quill = new Quill(target)
  quill.on('text-change', () => set(quill.getText().replace(/\n$/, '')))
} else if (kind === 'lexical') {
  const root = document.createElement('div')
  root.id = 'ask-input'
  root.setAttribute('role', 'textbox')
  root.setAttribute('contenteditable', 'true')
  mount.append(root)
  const editor = createEditor({ namespace: 'fx', onError: (e) => { throw e } })
  editor.setRootElement(root)
  registerRichText(editor)
  editor.update(() => { $getRoot().append($createParagraphNode()) })
  editor.registerUpdateListener(({ editorState }) => {
    editorState.read(() => set($getRoot().getChildren().map((c) => c.getTextContent()).join('\n')))
  })
} else if (kind === 'react') {
  const App = () => {
    const [value, setValue] = useState('')
    set(value)
    return h('textarea', { id: 'userInput', value, rows: 3, onChange: (e: any) => setValue(e.target.value) })
  }
  createRoot(mount).render(h(App))
} else if (kind === 'textarea') {
  const area = document.createElement('textarea')
  area.id = 'chat-input'
  area.rows = 3
  area.addEventListener('input', () => set(area.value))
  mount.append(area)
} else if (kind === 'hostile') {
  // A composer that, once `fxBlock` is set, does not recognise any edit and paints its own last state back over the DOM
  // (a controlled editor that only takes changes it made itself): Frizz must notice the text did not take, leave the box
  // exactly as it was, and say so
  const div = document.createElement('div')
  div.setAttribute('contenteditable', 'true')
  div.id = 'hostile'
  let snapshot = ''
  div.addEventListener('input', () => {
    if ((window as any).fxBlock) { div.innerText = snapshot; return }
    snapshot = div.innerText.replace(/\n+$/, '')
    set(snapshot)
  })
  mount.append(div)
} else {
  const div = document.createElement('div')
  div.setAttribute('contenteditable', 'true')
  div.id = 'plain'
  div.addEventListener('input', () => set(div.innerText.replace(/\n+$/, '')))
  mount.append(div)
}
