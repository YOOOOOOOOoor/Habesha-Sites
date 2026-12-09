import { register } from "node:module";
import { resolve } from "node:path";

process.env.TSX_TSCONFIG_PATH ??= resolve(process.cwd(), "apps/web/tsconfig.json");
register("./test-css-loader.mjs", import.meta.url);
