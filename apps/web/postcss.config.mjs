/* global URL */
import { fileURLToPath } from 'node:url';

export default {
  plugins: {
    '@tailwindcss/postcss': {},
    [fileURLToPath(new URL('./postcss-sem-fontes-externas.cjs', import.meta.url))]: {},
  },
};
