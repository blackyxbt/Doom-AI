import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Foundry project: vendored libraries and build output aren't ours to lint.
    "contracts/lib/**",
    "contracts/out/**",
    "contracts/cache/**",
    // Go's official wasm_exec.js for Lighter's signer — vendored verbatim, must match the Go build.
    "public/lighter/**",
  ]),
]);

export default eslintConfig;
