// tsc emits extensionless relative imports; Node's ESM loader needs the .js.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = '.physics-build';
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const p = join(dir, f);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.\/[^']+?)'/g, "from '$1.js'"));
}
