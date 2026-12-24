// Usage: cd tools/vendor-supabase && npm install && npm run build
// Produces js/vendor/supabase.js (ES module, minified) from the pinned official package. Review the diff when upgrading.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('node_modules/@supabase/supabase-js/package.json', 'utf8'));
await build({ entryPoints: ['node_modules/@supabase/supabase-js/dist/index.mjs'], bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true, legalComments: 'none',
  banner: { js: `/* @supabase/supabase-js ${pkg.version} (MIT) bundled with esbuild for Orvya. Do not edit; rebuild with tools/vendor-supabase. */` }, outfile: '../../js/vendor/supabase.js' });
writeFileSync('../../js/vendor/SUPABASE-VERSION.txt', `@supabase/supabase-js ${pkg.version}\nlicense: ${pkg.license}\nbuilt by tools/vendor-supabase\n`);
console.log('built supabase-js', pkg.version);
