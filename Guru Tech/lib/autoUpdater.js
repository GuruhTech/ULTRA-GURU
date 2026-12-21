import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import axios from 'axios';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
// ROOT must be the repository root (the folder holding the root index.js, package.json and "Guru Tech").
// The bot's working directory is "Guru Tech", so deriving ROOT from cwd copied the whole repo INTO that folder.
const APP_DIR = process.cwd();
const _fromFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOT = (fs.existsSync(path.join(_fromFile, 'package.json')) && fs.existsSync(path.join(_fromFile, 'Guru Tech')))
  ? _fromFile
  : APP_DIR;
const UPDATE_COOLDOWN_FILE = path.join(APP_DIR, '.ultra-guru-last-update');
const UPDATE_COOLDOWN_MS = 10 * 60 * 1000;
const REPOSITORY = 'GuruhTech/ULTRA-GURU';
const BRANCH = 'main';
const UPDATE_TIMEOUT = 120000;
const ARCHIVE_HEAD_FILE = path.join(ROOT, '.ultra-guru-update-head');
const PRESERVE_TOP_LEVEL = new Set([
  '.git',
  'node_modules',
  '.env',
  'config.env',
  'session.json',
  'creds.json',
  'whatsasena.json',
  'auth',
  'Session',
  'session'
]);

const commandOptions = { cwd: ROOT, timeout: 300000, maxBuffer: 20 * 1024 * 1024 };

function githubHeaders() {
  return { 'User-Agent': 'ULTRA-GURU auto-updater', Accept: 'application/vnd.github+json' };
}

function isHerokuRuntime() {
  return Boolean(process.env.DYNO || process.env.HEROKU_APP_NAME);
}

async function git(args) {
  return execFileAsync('git', args, commandOptions);
}

async function hasGitCheckout() {
  try {
    await git(['rev-parse', '--is-inside-work-tree']);
    return true;
  } catch {
    return false;
  }
}

async function updateGitCheckout() {
  let branch = BRANCH;
  try {
    const { stdout } = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
    if (stdout.trim() && stdout.trim() !== 'HEAD') branch = stdout.trim();
  } catch {}

  await git(['fetch', '--quiet', 'origin', branch]);
  const { stdout: local } = await git(['rev-parse', 'HEAD']);
  const { stdout: remote } = await git(['rev-parse', `origin/${branch}`]);
  if (local.trim() === remote.trim()) return { updated: false, head: local.trim().slice(0, 7) };

  const settingsPath = path.join(APP_DIR, 'whatsasena.json');
  let settingsBackup = null;
  try { settingsBackup = fs.readFileSync(settingsPath); } catch {}
  const beforePkg = packageFingerprint();
  await git(['reset', '--hard', `origin/${branch}`]);
  if (settingsBackup) {
    try { fs.writeFileSync(settingsPath, settingsBackup); } catch {}
  }
  const { stdout: head } = await git(['rev-parse', 'HEAD']);
  return { updated: true, head: head.trim().slice(0, 7), packageChanged: packageFingerprint() !== beforePkg };
}

function copyArchive(srcDir) {
  fs.cpSync(srcDir, ROOT, {
    recursive: true,
    force: true,
    filter: (source) => {
      const relative = path.relative(srcDir, source);
      if (!relative) return true;
      const top = relative.split(path.sep)[0];
      if (PRESERVE_TOP_LEVEL.has(top)) return false;
      const parts = relative.split(path.sep);
      if (parts.includes('node_modules') || parts.includes('Session') || parts.includes('.env')) return false;
      if (relative.endsWith('.session')) return false;
      if (top === 'database' && relative.endsWith('.db')) return false;
      return true;
    }
  });
}

function packageFingerprint() {
  const h = crypto.createHash('sha1');
  for (const file of [path.join(ROOT, 'package.json'), path.join(APP_DIR, 'package.json')]) {
    try { h.update(fs.readFileSync(file)); } catch {}
  }
  return h.digest('hex');
}

function inCooldown() {
  try { return Date.now() - fs.statSync(UPDATE_COOLDOWN_FILE).mtimeMs < UPDATE_COOLDOWN_MS; } catch { return false; }
}

function markUpdated() {
  try { fs.writeFileSync(UPDATE_COOLDOWN_FILE, String(Date.now())); } catch {}
}

async function updateArchive() {
  const archivePath = path.join(ROOT, '.ultra-guru-update.zip');
  const extractRoot = path.join(ROOT, '.ultra-guru-update');
  const archiveUrl = `https://github.com/${REPOSITORY}/archive/refs/heads/${encodeURIComponent(BRANCH)}.zip`;

  try {
    let remoteHead = '';
    try {
      const { data } = await axios.get(`https://api.github.com/repos/${REPOSITORY}/commits/${encodeURIComponent(BRANCH)}`, {
        timeout: Math.min(UPDATE_TIMEOUT, 15000),
        headers: githubHeaders()
      });
      remoteHead = String(data?.sha || '').trim();
    } catch {}

    // Without the remote commit id we cannot tell whether we are current, and re-applying on every
    // start would restart the bot in a loop. Skip instead.
    if (!remoteHead) return { updated: false, packageChanged: false, head: 'unknown' };

    if (remoteHead) {
      try {
        const localHead = fs.readFileSync(ARCHIVE_HEAD_FILE, 'utf8').trim();
        if (localHead === remoteHead) {
          return { updated: false, packageChanged: false, head: remoteHead.slice(0, 7) };
        }
      } catch {}
    }

    const before = packageFingerprint();
    const response = await axios.get(archiveUrl, {
      responseType: 'arraybuffer',
      timeout: UPDATE_TIMEOUT,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      headers: githubHeaders()
    });
    fs.writeFileSync(archivePath, Buffer.from(response.data));

    const { default: AdmZip } = await import('adm-zip');
    fs.rmSync(extractRoot, { recursive: true, force: true });
    new AdmZip(archivePath).extractAllTo(extractRoot, true);

    const directories = fs.readdirSync(extractRoot)
      .map((entry) => path.join(extractRoot, entry))
      .filter((entry) => fs.statSync(entry).isDirectory());
    if (!directories.length) throw new Error('GitHub archive contained no project directory');

    copyArchive(directories[0]);
    if (remoteHead) fs.writeFileSync(ARCHIVE_HEAD_FILE, `${remoteHead}\n`);
    return { updated: true, packageChanged: packageFingerprint() !== before, head: remoteHead.slice(0, 7) };
  } finally {
    fs.rmSync(archivePath, { force: true });
    fs.rmSync(extractRoot, { recursive: true, force: true });
  }
}

async function installDependenciesIfNeeded(packageChanged) {
  if (!packageChanged) return 'dependencies unchanged';
  // Never install packages from inside the running bot: on small panels it runs out of memory
  // and leaves a half-installed node_modules. The host installs packages on the next start.
  if (String(process.env.AUTO_INSTALL_DEPS || '').trim().toLowerCase() !== 'true') {
    return 'package.json changed; packages will be installed by the host on the next restart';
  }
  try {
    await execFileAsync('npm', ['install', '--no-audit', '--no-fund'], commandOptions);
    return 'dependencies installed';
  } catch (error) {
    return `dependency install warning: ${String(error.message || error).split('\n')[0]}`;
  }
}

export async function updateFromGitHub() {
  const hasCheckout = await hasGitCheckout();
  if (isHerokuRuntime() && !hasCheckout) {
    return {
      updated: false,
      head: 'heroku-slug',
      packageChanged: false,
      dependencyNote: 'archive self-updates skipped on ephemeral Heroku dyno'
    };
  }
  if (inCooldown()) return { updated: false, head: 'cooldown', packageChanged: false, dependencyNote: 'recent update, skipping' };
  const result = hasCheckout ? await updateGitCheckout() : await updateArchive();
  if (result.updated) markUpdated();
  return { ...result, dependencyNote: await installDependenciesIfNeeded(result.packageChanged) };
}

/** True on Pterodactyl-style game/bot panels (Katabump, bot-hosting, ...). */
export function isPanelRuntime() {
  return Boolean(process.env.P_SERVER_UUID || process.env.P_SERVER_LOCATION) || process.cwd().startsWith('/home/container');
}

/**
 * Restart the bot.
 * - Panels: exit with a NON-ZERO code. The panel daemon then restarts the server and reinstalls packages
 *   BEFORE the bot starts (so there is enough memory). A clean exit (0) is not restarted by panels, and a
 *   child process started from here is killed when the container stops.
 * - Heroku: exit 0 (the platform restarts the dyno).
 * - Anywhere else: start a fresh process, then exit.
 */
export function restartCurrentProcess(delay = 1500) {
  setTimeout(() => {
    if (process.env.DYNO || process.env.HEROKU_APP_NAME) {
      process.exit(0);
      return;
    }
    if (isPanelRuntime()) {
      process.exit(1);
      return;
    }
    try {
      const child = execFile(process.execPath, process.argv.slice(1), {
        cwd: APP_DIR,
        detached: true,
        stdio: 'inherit'
      });
      child.unref?.();
      child.once('error', () => process.exit(1));
      process.exit(0);
    } catch {
      process.exit(1);
    }
  }, delay);
}

export { REPOSITORY, BRANCH };
