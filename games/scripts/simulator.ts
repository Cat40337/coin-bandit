import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { startSimulator } from "../../server/simulator/server.mts";

const output = await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)), entryPoints: ["src/simulator/main.tsx"],
  bundle: true, write: false, outdir: "simulator", minify: true, target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
});
await startSimulator(output.outputFiles);
