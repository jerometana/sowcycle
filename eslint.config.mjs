import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const require = createRequire(import.meta.url);

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
  // Without this, apps/mobile's hoisted react-hooks 7 replaces the version eslint-config-next declares.
  resolvePluginsRelativeTo: dirname(require.resolve("eslint-config-next/package.json")),
});

const config = [
  {
    // apps/mobile has its own config and `lint` script.
    ignores: [".next/**", "apps/**", "next-env.d.ts", "public/**"],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // 62 existing uses when lint was introduced. Make this an error again once they are typed.
    rules: { "@typescript-eslint/no-explicit-any": "warn" },
  },
];

export default config;
