import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const resonare = createApp();

const server = serve(
  {
    fetch: resonare.app.fetch,
    port: resonare.config.port,
  },
  (info) => {
    console.log(
      `Resonare listening on http://localhost:${info.port} (data: ${resonare.config.dataDir})`,
    );
  },
);

let shuttingDown = false;
const shutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;

  const forceTimer = setTimeout(() => {
    resonare.close();
    process.exit(0);
  }, 3000);
  forceTimer.unref();

  server.close(() => {
    clearTimeout(forceTimer);
    resonare.close();
    process.exit(0);
  });

  if ("closeIdleConnections" in server && typeof server.closeIdleConnections === "function") {
    server.closeIdleConnections();
  }
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
