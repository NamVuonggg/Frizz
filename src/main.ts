import { createApp } from 'vue'
import App from './App.vue'
import './assets/main.css'
import { i18n } from './i18n'
import './lib/display' // applies the saved theme and language before the first render

createApp(App).use(i18n).mount('#app')
