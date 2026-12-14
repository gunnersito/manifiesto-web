import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // El código que ya existía antes de tener lint en local incumple estas
    // tres reglas: 52 usos de `any` y 31 avisos de hooks de React 19. Se
    // dejan como aviso para que `npm run lint` sirva desde hoy: se ven todos,
    // pero no impiden terminar. Al limpiarlos se pueden volver a poner como
    // error.
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
