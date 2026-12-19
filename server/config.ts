import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const port = Number(
  process.env.RELAYDESK_PORT || process.env.PORT || 4789,
);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("无效的本地服务端口");
export const dataDir = resolve(
  process.env.RELAYDESK_DATA_DIR ||
    fileURLToPath(new URL("../data/", import.meta.url)),
);
