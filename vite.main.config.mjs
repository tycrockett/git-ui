import { defineConfig } from 'vite';
import commonjs from '@rollup/plugin-commonjs';

// https://vitejs.dev/config
export default defineConfig({
  plugins: [commonjs({ include: ['src/ptyd/**'] })],
  build: {
    rollupOptions: {
      external: ['node-pty', 'ws'],
    },
  },
});
