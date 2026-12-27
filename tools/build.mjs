import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
const files = [
    'index.html', 'styles.css', 'manifest.webmanifest',
    'src/app.mjs', 'src/domain.mjs', 'src/db.mjs', 'src/sync.mjs',
    'src/notes.mjs', 'src/device-settings.mjs', 'src/experience.mjs',
    'src/completion-sound.mjs', 'src/motion.mjs', 'assets/icon.svg',
    'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-maskable-512.png',
];
const publicConfig = "window.MEMOREZ_CONFIG = { url: '', anonKey: '' };\n";
const hash = createHash('sha256');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of files) {
    const target = join(output, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(root, file), target);
    hash.update(file).update(await readFile(target));
}
const worker = await readFile(join(root, 'sw.js'), 'utf8');
hash.update(publicConfig).update(worker);
const revision = hash.digest('hex').slice(0, 16);
await writeFile(join(output, 'sw.js'), worker.replace('1.4.1', `1.4.1-${revision}`));
// La configuration personnelle reste dans le navigateur, jamais dans le site publié.
await writeFile(join(output, 'config.js'), publicConfig);
await writeFile(join(output, '.nojekyll'), '');
console.log(`Site statique prêt dans dist/ (${revision})`);
