import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import * as vueCompiler from 'vue/compiler-sfc'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import tailwindcss from '@tailwindcss/vite'

import { cloudflare } from "@cloudflare/vite-plugin"

// https://vite.dev/config/
export default defineConfig({
	plugins: [
		// Pass the compiler explicitly: plugin-vue otherwise resolves it lazily in
		// buildStart, and a file change racing a dev-server restart can hit
		// handleHotUpdate with a null compiler ("invalidateTypeCache" TypeError).
		vue({ compiler: vueCompiler }),
		tailwindcss(),
		vueDevTools(),
		cloudflare()
	],
	resolve: {
		alias: {
			'@': fileURLToPath(new URL('./src', import.meta.url))
		},
	},
})
