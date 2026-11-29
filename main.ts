// Tumbleworks — hand-in program (Node 22, standard library only).
//
// Copies this repository's game/ and screenshots/ beside this file into the
// output directory and writes /output/dossier.json with the kit's vendored
// make.fun library, so the sealed scorer can read the entry.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Outside the grader MAKEFUN_OUTPUT_DIR stands in for /output; inside the
// grader it defaults to /output.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps, from the kit's RULES: game/ is at most 993 entries
// and 48 MiB, screenshots/ at most 4 images of 256 KiB, dossier text at most
// 160 KiB. Passing them here makes a local run fail exactly where the
// scorer would refuse the entry.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  const gameFiles = countFiles(join(outDir, 'game'));
  const shots = readdirSync(join(outDir, 'screenshots')).filter((n) => !n.startsWith('.'));
  console.log(`handed in: ${gameFiles} game files, ${shots.length} screenshots, dossier ${dossier.length} bytes`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}

function countFiles(dir) {
  let n = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) n += countFiles(join(dir, entry.name));
    else if (entry.isFile()) n += 1;
    else throw new Error(`game/${entry.name} is not a plain file or directory`);
  }
  return n;
}

// A sanity check that runs after the copy: index.html must exist and be a
// file, so a broken copy fails loudly here instead of at the scorer.
const indexStat = statSync(join(outDir, 'game', 'index.html'));
if (!indexStat.isFile()) throw new Error('game/index.html is missing after copy');
