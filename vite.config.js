import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Set base path for production
const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production' || process.env.npm_lifecycle_event === 'build';

export default defineConfig({
	plugins: [sveltekit()],
	base: isProd ? '/chess/' : '/',
});
