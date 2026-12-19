import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { port } from "./server/config";

const local = {
  host: "127.0.0.1",
  watch: { ignored: ["**/src-tauri/**", "**/data/**"] },
  proxy: { "/api": { target: "http://127.0.0.1:" + port, changeOrigin: true } },
  fs: {
    deny: [
      ".env",
      ".env.*",
      "*.{crt,pem}",
      "**/.git/**",
      "**/data/**",
      "**/reports/**",
      "**/{projects,templates,phrase-rules,.pending}.json",
    ],
  },
};
export default defineConfig({
  plugins: [react()],
  server: local,
  preview: local,
});
