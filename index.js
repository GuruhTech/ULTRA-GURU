import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.dirname(fileURLToPath(import.meta.url));
const applicationRoot = path.join(repositoryRoot, 'Guru Tech');

// ───────────── startup guard: keeps node_modules healthy, no manual deleting ─────────────
// Self-contained on purpose: it must work even when node_modules is missing or broken.
const C = { g: '\x1b[32m', c: '\x1b[36m', w: '\x1b[37m', r: '\x1b[31m', b: '\x1b[1m', x: '\x1b[0m' };

function printBox(section, rows) {
    const title = String(process.env.BOTNAME || 'ULTRA GURU').trim();
    const width = Math.max(...rows.map(([l]) => l.length));
    const out = [
        C.g + '╭━━━━❲〘  ' + C.x + C.b + C.c + `*${title}*` + C.x + C.g + ' 〙❳━━━━╮' + C.x,
        C.g + '> ╭────━❮ ' + C.x + C.b + C.c + section + C.x + C.g + ' ❯━────' + C.x,
        ...rows.map(([l, v, color]) => C.g + '> ├⊷ ' + C.x + C.w + l.padEnd(width) + C.x + C.g + ' ⟶  ' + C.x + (color || C.c) + `*${v}*` + C.x),
        C.g + '> ╰━' + C.x,
        C.g + '╰──────━❮    ❖    ❯━──────╯' + C.x,
    ];
    console.log('\n' + out.join('\n') + '\n');
}

const rootModules = path.join(repositoryRoot, 'node_modules');
const nestedModules = path.join(applicationRoot, 'node_modules');
const repairMarker = path.join(applicationRoot, '.ultra-guru-repair');

/** Names of packages from the root package.json that are not fully present in node_modules. */
function missingPackages() {
    let deps = {};
    try { deps = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')).dependencies || {}; } catch { return []; }
    return Object.keys(deps).filter((name) => !fs.existsSync(path.join(rootModules, name, 'package.json')));
}

function removeNestedModules() {
    if (!fs.existsSync(nestedModules)) return false;
    try {
        fs.rmSync(nestedModules, { recursive: true, force: true });
        return true;
    } catch {
        return false;
    }
}

function recentlyRepaired() {
    try { return Date.now() - fs.statSync(repairMarker).mtimeMs < 5 * 60 * 1000; } catch { return false; }
}

function ensureHealthyInstall() {
    // 1. The packages live in the MAIN node_modules. A second copy inside "Guru Tech" shadows it and is
    //    often half-installed (small panels run out of memory), so it is removed whenever it appears.
    let missing = missingPackages();
    const removedNested = removeNestedModules();

    // 2. If the main install is incomplete, repair it now, before the bot is running (plenty of memory).
    let repaired = false;
    if (missing.length && !recentlyRepaired()) {
        try { fs.writeFileSync(repairMarker, new Date().toISOString() + '\n'); } catch {}
        printBox('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐑𝐄𝐏𝐀𝐈𝐑', [
            ['Problem', `${missing.length} package(s) missing from node_modules`, C.r],
            ['Action', 'Reinstalling packages now. This can take a few minutes'],
        ]);
        spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], {
            cwd: repositoryRoot,
            stdio: 'inherit',
            shell: process.platform === 'win32',
            timeout: 15 * 60 * 1000,
            env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=256' },
        });
        removeNestedModules(); // an install must never leave a copy inside "Guru Tech"
        missing = missingPackages();
        repaired = true;
    }

    if (missing.length) {
        printBox('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐏𝐑𝐎𝐁𝐋𝐄𝐌', [
            ['Problem', `${missing.length} package(s) still missing: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ', ...' : ''}`, C.r],
            ['Step 1', 'Make sure the server has free disk space'],
            ['Step 2', 'Restart the server so the packages install again'],
        ]);
        process.exit(1);
    }
    if (removedNested || repaired) {
        printBox('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐇𝐄𝐀𝐋𝐓𝐇', [
            ['Cleanup', removedNested ? 'Removed the stray node_modules inside "Guru Tech"' : 'none needed'],
            ['Repair', repaired ? 'Packages reinstalled' : 'none needed'],
            ['Status', 'Packages OK ✓', C.g],
        ]);
    }
}

/** Returns true if the error was a missing/broken package and guidance was printed. */
function explainInstallError(err) {
    const code = err && err.code;
    const msg = String((err && err.message) || '');
    if (code !== 'ERR_MODULE_NOT_FOUND' && code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') return false;
    if (!/node_modules/.test(msg + ' ' + String(err.url || ''))) return false;
    const pkgMatch = msg.match(/Cannot find package '([^']+)'/) || msg.match(/node_modules[\\/](@[^\\/]+[\\/][^\\/]+|[^\\/]+)/);
    printBox('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐏𝐑𝐎𝐁𝐋𝐄𝐌', [
        ['Problem', 'A required package is missing or broken', C.r],
        ['Package', pkgMatch ? pkgMatch[1].replace(/\\/g, '/') : 'unknown'],
        ['Next', 'Restarting. The packages are checked and repaired automatically on start'],
    ]);
    return true;
}

ensureHealthyInstall();

try {
    await import('dotenv/config');
    process.chdir(applicationRoot);
    await import(new URL('./Guru Tech/index.js', import.meta.url));
} catch (err) {
    if (explainInstallError(err)) {
        // Wait a moment so the panel can restart us, and the repair above runs again on the next start.
        try { fs.rmSync(repairMarker, { force: true }); } catch {}
        process.exit(1);
    }
    throw err;
}
