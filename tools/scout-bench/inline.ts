/** Turn the bench build into one HTML file: the script is put inline. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'tools/out/scout-bench';
let html = readFileSync(join(dir, 'index.html'), 'utf8');
const js = readdirSync(join(dir, 'assets')).find((f) => f.endsWith('.js'));
if (!js) throw new Error('no script in the build');
const code = readFileSync(join(dir, 'assets', js), 'utf8').replace(/<\/script/gi, '<\\/script');
html = html.replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/, () => '');
html += `\n<script type="module">\n${code}\n</script>\n`;
writeFileSync('tools/out/ember-scout-bench.html', html);
console.log(`tools/out/ember-scout-bench.html: ${(html.length / 1024).toFixed(0)} KB`);
