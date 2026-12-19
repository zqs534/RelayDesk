import { createApi } from "./api";
import { port, dataDir } from "./config";
createApi(dataDir).listen(port, "127.0.0.1", () => {
  console.log("RelayDesk API http://127.0.0.1:" + port + " · " + dataDir);
});
