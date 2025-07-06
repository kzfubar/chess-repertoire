import adapter from '@sveltejs/adapter-auto';

/** @type {import('@sveltejs/kit').Config} */
const isProd = process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'build';
const config = {
	kit: {
		adapter: adapter(),
		paths: {
			base: isProd ? '/chess' : ''
		}
	}
};

export default config;
