import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sourceRoot = join(root, 'public', 'videos', 'study-room');
const targetRoot = join(root, 'cloudflare', 'chat-worker', 'site-assets');
const trackedFiles = execFileSync(
  'git',
  ['ls-files', '-z', '--', 'public/videos/study-room'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter((file) => file.endsWith('.mp4'));

if (trackedFiles.length === 0) {
  throw new Error('No tracked scene videos found.');
}

rmSync(targetRoot, { recursive: true, force: true });
let totalBytes = 0;

for (const trackedFile of trackedFiles) {
  const source = join(root, trackedFile);
  const size = statSync(source).size;
  if (size > 25 * 1024 * 1024) {
    throw new Error(`${trackedFile} exceeds the Cloudflare Assets file limit.`);
  }
  const target = join(targetRoot, relative(sourceRoot, source));
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  totalBytes += size;
}

console.log(
  `Staged ${trackedFiles.length} scene videos (${(totalBytes / 1024 / 1024).toFixed(2)} MiB).`,
);
