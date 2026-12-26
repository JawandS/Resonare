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

const shutdown = () => {
  server.close(() => {
    resonare.close();
    process.exit(0);
  });
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
