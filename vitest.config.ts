import { defineConfig } from "vitest/config";

// Eigene Konfiguration, weil vite.config.ts die Oberfläche unter web/ als Wurzel hat
export default defineConfig({ test: { root: ".", include: ["test/**/*.test.ts"] } });
