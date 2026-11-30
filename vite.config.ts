import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path, { dirname } from "path";
import { fileURLToPath } from "url";
import { visualizer } from "rollup-plugin-visualizer";
import {
  assertNoSensitivePublicEnv,
  emitVersionManifest,
  readViteBuildMetadata,
} from './scripts/viteBuildMetadata.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default defineConfig(({ command, mode }) => {
  const publicEnv = loadEnv(mode, __dirname, 'VITE_');
  assertNoSensitivePublicEnv(publicEnv);
  const { appVersion, buildHash, sourceCommit, wasmHash } = readViteBuildMetadata(__dirname);

  return {
    base: process.env.VITE_BASE_PATH || (command === 'build' ? './' : '/'),
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __BUILD_HASH__: JSON.stringify(buildHash),
      __WASM_HASH__: JSON.stringify(wasmHash),
    },
    plugins: [
      react(),
      tailwindcss(),
      emitVersionManifest({ appVersion, buildHash, sourceCommit, wasmHash }, publicEnv, mode),
      ...(command === 'build' ? [visualizer({ filename: 'dist/bundle-stats.html', gzipSize: true, brotliSize: true })] : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "client", "src"),
        "@shared": path.resolve(__dirname, "shared"),
      },
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      // Pre-bundle heavy / hot-path deps so cold page loads don't stall.
      // Only includes deps actually present in package.json — Vite errors
      // out if you list a missing one.
      include: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'framer-motion',
        'zustand',
        'gsap',
        'uuid',
      ],
    },
    root: path.resolve(__dirname, "client"),
    envDir: __dirname,
    build: {
      outDir: path.resolve(__dirname, "dist/public"),
      emptyOutDir: true,
      target: 'esnext',
      /*
        After vendor/data splitting, the remaining heavy chunks are intentional:
        Pixi, the chess surface, and the main game store graph. A 500 kB warning
        threshold keeps the build focused on real regressions instead of
        re-flagging known large gameplay chunks on every build.
      */
      chunkSizeWarningLimit: 500,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // Vendor splits — isolate heavy node_modules with explicit priority.
              { name: 'react-vendor', test: /node_modules[\\/]react(?:-dom)?[\\/]/, priority: 100 },
              { name: 'pixi-vendor', test: /node_modules[\\/]pixi(?:\.js|-[^\\/]+)[\\/]/, priority: 90 },
              { name: 'ui-vendor', test: /node_modules[\\/](?:framer-motion|@react-spring)[\\/]/, priority: 80 },
              { name: 'state-vendor', test: /node_modules[\\/](?:zustand|@tanstack)[\\/]/, priority: 70 },
              { name: 'anim-vendor', test: /node_modules[\\/]gsap[\\/]/, priority: 60 },
              { name: 'network-vendor', test: /node_modules[\\/](?:peerjs|uuid)[\\/]/, priority: 50 },
              { name: 'db-vendor', test: /node_modules[\\/](?:drizzle|idb)[\\/]/, priority: 40 },

              // Card data splits — large static registries benefit from stable chunks.
              { name: 'card-data-pets', test: /[\\/]game[\\/]data[\\/]cardRegistry[\\/]sets[\\/]core[\\/]pets[\\/]/, priority: 30 },
              { name: 'card-data-neutrals', test: /[\\/]game[\\/]data[\\/]cardRegistry[\\/]sets[\\/]core[\\/]neutrals[\\/]/, priority: 29 },
              { name: 'card-data-classes', test: /[\\/]game[\\/]data[\\/]cardRegistry[\\/]sets[\\/]core[\\/]classes[\\/]/, priority: 28 },
              { name: 'card-data-sets', test: /[\\/]game[\\/]data[\\/]cardRegistry[\\/]sets[\\/]/, priority: 27 },
              { name: 'card-data-heroes', test: /[\\/]game[\\/]data[\\/]norseHeroes[\\/]/, priority: 26 },
              { name: 'card-data', test: /[\\/]game[\\/]data[\\/]/, priority: 24 },
            ],
          },
        },
      },
    },
    assetsInclude: ["**/*.mp3", "**/*.ogg", "**/*.wav"],
  };
});

