import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Explícito para que funcione también lanzado desde la raíz (Stryker).
  root: fileURLToPath(new URL('.', import.meta.url)),
});
