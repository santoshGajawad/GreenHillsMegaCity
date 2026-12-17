import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const base = process.env.GITHUB_ACTIONS === 'true' ? '/GreenHillsMegaCity/' : '/';
export default defineConfig({ base, plugins: [react()] });
