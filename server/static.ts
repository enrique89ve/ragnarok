import express, { type Express } from "express";
import fs from "fs";
import path, { dirname } from "path";
import { fileURLToPath } from "url";
import { z } from 'zod';
import { buildRagnarokBundleProfile, type RagnarokRuntimeConfig } from '../shared/runtimeConfig';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const distPath = path.resolve(__dirname, "public");
const bundleManifestSchema = z.object({
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  resetEpoch: z.string(),
  runtimeProfile: z.record(z.string(), z.string()),
});

export function verifyStaticRuntime(runtime: RagnarokRuntimeConfig, mode: string): void {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(distPath, 'version.json'), 'utf8'));
  const { resetEpoch, runtimeProfile } = bundleManifestSchema.parse(manifest);
  const expected = buildRagnarokBundleProfile(runtime, mode);
  const mismatchedFields = Object.entries(expected)
    .filter(([key, value]) => runtimeProfile[key] !== value)
    .map(([key]) => key);
  if (resetEpoch !== runtime.resetEpoch) mismatchedFields.push('resetEpoch');
  if (mismatchedFields.length > 0) {
    throw new Error(`Built browser runtime profile does not match server: ${mismatchedFields.join(', ')}`);
  }
}

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export function serveStatic(app: Express) {
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  app.get("/sw.js", (_req, res) => {
    res
      .type("application/javascript")
      .set({
        "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
        "Service-Worker-Allowed": "/",
      })
      .sendFile(path.resolve(distPath, "sw.js"));
  });

  app.get("/manifest.json", (_req, res) => {
    res
      .type("application/json")
      .set({
        "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      })
      .sendFile(path.resolve(distPath, "manifest.json"));
  });

  app.get("/version.json", (_req, res) => {
    res
      .type("application/json")
      .set({
        "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      })
      .sendFile(path.resolve(distPath, "version.json"));
  });

  app.get("/service-worker.js", (_req, res) => {
    res
      .status(404)
      .type("text/plain")
      .set("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate")
      .send("Service worker is served at /sw.js");
  });

  app.use(express.static(distPath, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith("index.html")) {
        res.setHeader("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
        return;
      }

      if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.json") || filePath.endsWith("version.json")) {
        res.setHeader("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
        return;
      }

      if (filePath.endsWith(".wasm") && !filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "no-cache, must-revalidate");
        return;
      }

      if (filePath.includes(`${path.sep}data${path.sep}`) && filePath.endsWith(".json")) {
        res.setHeader("Cache-Control", "no-cache, must-revalidate");
        return;
      }

      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }));

  app.use("/assets", (_req, res) => {
    res
      .status(404)
      .type("text/plain")
      .set("Cache-Control", "no-store")
      .send("Asset not found");
  });

  // Fall through to index.html if the file doesn't exist.
  app.use("*", (_req, res) => {
    res
      .set("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate")
      .sendFile(path.resolve(distPath, "index.html"));
  });
}
