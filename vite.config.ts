// The Cloudflare build (vinext). `npm run dev` and `npm run build` still use Next.js.
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: [
      // Cloudflare storage and limits in place of local files and memory.
      { find: /^@\/lib\/platform$/, replacement: fileURLToPath(new URL("./worker/platform.ts", import.meta.url)) },
    ],
  },
  plugins: [
    tailwindcss(),
    vinext(),
    cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } }),
  ],
});
