import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://e-uvita.github.io",
  output: "static",
  base: "/presuntodepredador",
  trailingSlash: "always",
  devToolbar: { enabled: true },
  experimental: {
    chromeDevtoolsWorkspace: true,
  },
});
