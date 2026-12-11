import { createApp } from 'vue'
import App from './App.vue'
// the browser's prompt to install the app comes early: watched from the start (app.md APP-12.7)
import './install'
import './style.css'

createApp(App).mount('#app')
