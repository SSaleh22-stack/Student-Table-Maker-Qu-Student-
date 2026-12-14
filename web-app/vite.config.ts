import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  // Relative paths, so the same build works at qustudent.net and at the
  // github.io/Student-Table-Maker-Qu-Student-/ address (the site has a single page).
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Ensure .nojekyll is copied from public folder
    copyPublicDir: true,
  },
  publicDir: 'public',
  // The import shares files from mobile-app (src/lib/guestImport.ts), whose tsconfig extends Expo's,
  // which isn't installed when only web-app is (the deploy workflow): every file gets these
  // options (web-app/tsconfig.json's that matter to esbuild) instead of its nearest tsconfig.
  esbuild: {
    tsconfigRaw: JSON.stringify({ compilerOptions: { target: 'ES2020', useDefineForClassFields: true, jsx: 'react-jsx' } }),
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0', // Allow access from network (for iPad on same network)
    port: 3000,
    // The import shares the app's university list, readers' types and logos (src/lib/guestImport.ts):
    // only those folders outside web-app are served.
    fs: {
      allow: [
        __dirname,
        resolve(__dirname, '../mobile-app/src/lib/portal'),
        resolve(__dirname, '../mobile-app/src/lib/types.ts'),
        resolve(__dirname, '../mobile-app/assets/universities'),
      ],
    },
  },
});

