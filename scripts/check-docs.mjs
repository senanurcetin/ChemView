import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Detect broken in-repo Markdown links and stale portfolio screenshots. */
const repo = process.cwd();
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const markdown = tracked.filter((name) => name.endsWith('.md'));
const violations = [];

for (const file of markdown) {
  const contents = readFileSync(path.join(repo, file), 'utf8');
  const links = contents.matchAll(/!?\[[^\]]*\]\((<?[^)\s]+>?)(?:\s+["'][^"']*["'])?\)/g);
  for (const [, rawLink] of links) {
    const link = rawLink.replace(/^<|>$/g, '').split('#')[0].split('?')[0];
    if (!link || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link)) continue;
    let decoded = link;
    try {
      decoded = decodeURIComponent(link);
    } catch {
      violations.push(file + ': invalid URL encoding: ' + link);
      continue;
    }
    const absolute = path.resolve(repo, path.dirname(file), decoded);
    if (absolute !== repo && !absolute.startsWith(repo + path.sep)) {
      violations.push(file + ': link leaves repository: ' + link);
    } else if (!existsSync(absolute)) {
      violations.push(file + ': missing linked path: ' + link);
    }
  }
}

// SHA-256 fingerprints of actual CI-origin full-page and focused captures.
// Update these only with the source workflow evidence in docs/design-qa.md.
const images = [
  [
    'docs/assets/chemview-1366x768.png',
    1366,
    768,
    'cd300b14d80d16cd7b6a7b0a7069dbe1f9104efcedb6d2b4fea878287970e651',
  ],
  [
    'docs/assets/chemview-dashboard.png',
    1440,
    900,
    '082ff6f79c696b23830d3c76084f8400e468b7ac255f513b3f0b1ebd33478677',
  ],
  [
    'docs/assets/chemview-engineering-evidence.png',
    1440,
    900,
    '5cec03bca1eaa7d84e75ac72750ad018fc33b37bbc8688555e8aae9f5a3b05b0',
  ],
  [
    'docs/assets/chemview-1920x1080.png',
    1920,
    1080,
    'e0d23b37c3cbf4fde40c651832c875c7cf12ec8a88017f445dbdc0d48c210e94',
  ],
];
for (const [name, targetWidth, minHeight, expectedSha256] of images) {
  const filename = path.join(repo, name);
  if (!existsSync(filename)) {
    violations.push('Missing committed screenshot ' + name);
    continue;
  }
  const bytes = readFileSync(filename);
  if (
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.length < 24 ||
    bytes.readUInt32BE(16) !== targetWidth ||
    bytes.readUInt32BE(20) < minHeight ||
    createHash('sha256').update(bytes).digest('hex') !== expectedSha256
  ) {
    violations.push(
      name + ': invalid PNG signature, dimensions or reviewed screenshot fingerprint',
    );
  }
}

// Keep one canonical document for each engineering subject, with a single
// discoverable README entry point. These checks prevent document drift.
const canonicalDocs = [
  'docs/architecture.md',
  'docs/science-validation.md',
  'docs/design-qa.md',
  'docs/integration-verification.md',
];
const readme = readFileSync(path.join(repo, 'README.md'), 'utf8');
for (const name of canonicalDocs) {
  if (!tracked.includes(name)) {
    violations.push('Missing canonical documentation: ' + name);
  } else if (!readme.includes('](' + name + ')')) {
    violations.push('Canonical documentation missing from README index: ' + name);
  }
}

const reviewedAssets = new Set(images.map(([name]) => name));
for (const name of tracked.filter((entry) => entry.startsWith('docs/assets/'))) {
  if (!reviewedAssets.has(name)) {
    violations.push('Unreviewed asset in docs/assets/: ' + name);
  }
}

for (const redundant of [
  'docs/blueprint.md',
  'docs/scientific-model.md',
  'docs/hiring-summary.md',
]) {
  if (existsSync(path.join(repo, redundant))) {
    violations.push('Redundant legacy document must be consolidated: ' + redundant);
  }
}

if (violations.length) {
  for (const item of violations) console.error('DOC CHECK: ' + item);
  process.exitCode = 1;
} else {
  console.log(
    'Verified ' +
      markdown.length +
      ' Markdown files and ' +
      images.length +
      ' committed HMI screenshots.',
  );
}
