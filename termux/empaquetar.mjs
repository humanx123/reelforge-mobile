// Builds public/termux/servidor.tgz: FreeLLMAPI (pinned commit) in one file + its panel + the `reelforge` command,
// so the phone downloads ~4 MB and compiles nothing. It also writes the package's SHA-256 into public/termux.sh.
//   node termux/empaquetar.mjs [folder with a FreeLLMAPI clone already installed]
//   node termux/empaquetar.mjs --solo-comando   keeps the server already packed: only updates reelforge.mjs and parches.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { patchServer } from './parches.mjs';

const REPO = 'https://github.com/tashfeenahmed/freellmapi.git';
const COMMIT = 'dc8228cd45f498ffe37f20920af480207cc3745e';
const VERSION = '0.16.72';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const win = process.platform === 'win32';
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: win && cmd === 'npm' });

const work = mkdtempSync(join(tmpdir(), 'rf-termux-'));
const out = join(work, 'app');
const dest = join(ROOT, 'public/termux');
const tgz = join(dest, 'servidor.tgz');
const tar = win ? `${process.env.SystemRoot}\\System32\\tar.exe` : 'tar';
mkdirSync(out);
if (process.argv[2] === '--solo-comando') {
  execFileSync(tar, ['-xzf', tgz, '-C', out], { stdio: 'inherit' });
  pack();
  process.exit(0);
}
let src = process.argv[2] && resolve(process.argv[2]);
if (!src) {
  src = join(work, 'src');
  run('git', ['clone', '--filter=blob:none', REPO, src]);
  run('git', ['checkout', '--quiet', COMMIT], src);
  run('npm', ['ci', '--no-audit', '--no-fund', '--ignore-scripts'], src);
}
const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: src, encoding: 'utf8' }).trim();
if (at !== COMMIT) throw new Error(`FreeLLMAPI está en ${at}, se esperaba ${COMMIT}`);
run('npm', ['run', 'build', '-w', 'client'], src);

const { build } = await import(pathToFileURL(createRequire(join(src, 'package.json')).resolve('esbuild')).href);
let patched = 0, quiet = 0;
await build({
  entryPoints: [join(src, 'server/src/index.ts')], outfile: join(out, 'servidor.mjs'), absWorkingDir: src,
  bundle: true, platform: 'node', format: 'esm', target: 'node22', minifySyntax: true, legalComments: 'inline',
  external: ['better-sqlite3', 'sharp'], // native modules: the server already runs without them (sharp only edits images)
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  plugins: [{
    // FreeLLMAPI uses Node's own SQLite on Android only. This package has no native module, so it uses it everywhere.
    name: 'node-sqlite',
    setup: (b) => b.onLoad({ filter: /server[\\/]src[\\/]db[\\/]index\.ts$/ }, (a) => ({
      loader: 'ts',
      contents: readFileSync(a.path, 'utf8').replace("platform === 'android' ? nodeSqliteFactory : betterSqliteFactory", () => { patched++; return 'nodeSqliteFactory'; }),
    })),
  }, {
    // A new FreeLLMAPI turns on third-party services that need no key by itself. Here the person decides
    // (option 8 of `reelforge claves`), because those services receive the texts.
    name: 'sin-servicios-automaticos',
    setup: (b) => b.onLoad({ filter: /server[\\/]src[\\/]services[\\/]keyless-defaults\.ts$/ }, (a) => ({
      loader: 'ts',
      contents: readFileSync(a.path, 'utf8').replace("!== 'pending') return [];", () => { quiet++; return "!== 'activado-por-la-persona') return [];"; }),
    })),
  }],
});
if (quiet !== 1) throw new Error('No se encontró la activación automática: revisa server/src/services/keyless-defaults.ts');
if (patched !== 1) throw new Error('No se encontró la línea de SQLite: revisa server/src/db/index.ts');
cpSync(join(src, 'client/dist'), join(out, 'panel'), { recursive: true });
cpSync(join(src, 'LICENSE'), join(out, 'LICENSE-FreeLLMAPI'));
writeFileSync(join(out, 'VERSION'), `${VERSION}\n`);
writeFileSync(join(out, 'package.json'), '{ "type": "module", "private": true }\n');

const leak = readFileSync(join(out, 'servidor.mjs'), 'latin1').match(/[A-Z]:[\\/]+Users[\\/]+\w+/);
if (leak) throw new Error(`El paquete contiene una ruta personal: ${leak[0]}`);

pack();

function pack() {
  const server = join(out, 'servidor.mjs');
  writeFileSync(server, patchServer(readFileSync(server, 'utf8')));
  cpSync(join(HERE, 'reelforge.mjs'), join(out, 'reelforge.mjs'));
  mkdirSync(dest, { recursive: true });
  rmSync(tgz, { force: true });
  execFileSync(tar, ['-czf', tgz, '-C', out, '.'], { stdio: 'inherit' });
  const sha = createHash('sha256').update(readFileSync(tgz)).digest('hex');
  const sh = join(ROOT, 'public/termux.sh');
  writeFileSync(sh, readFileSync(sh, 'utf8').replace(/^SHA256=.*$/m, `SHA256=${sha}`));
  rmSync(work, { recursive: true, force: true });
  console.log(`✔ ${tgz} · ${(readFileSync(tgz).length / 1e6).toFixed(1)} MB · ${sha}`);
}
