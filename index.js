import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.dirname(fileURLToPath(import.meta.url));
const applicationRoot = path.join(repositoryRoot, 'Guru Tech');

// ───────────── startup guard: friendly guidance for broken installs ─────────────
// Self-contained on purpose: it must work even when node_modules is missing or broken.
const C = { g: '\x1b[32m', c: '\x1b[36m', w: '\x1b[37m', r: '\x1b[31m', b: '\x1b[1m', x: '\x1b[0m' };

function printGuide(section, rows) {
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

/** Returns true if the error was a broken/missing install and guidance was printed. */
function explainInstallError(err) {
    const code = err && err.code;
    const msg = String((err && err.message) || '');
    if (code !== 'ERR_MODULE_NOT_FOUND' && code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') return false;

    // Only treat it as an install problem when the missing thing lives in node_modules.
    const inNodeModules = /node_modules/.test(msg + ' ' + String(err.url || ''));
    const pkgMatch = msg.match(/Cannot find package '([^']+)'/) || msg.match(/node_modules[\\/](@[^\\/]+[\\/][^\\/]+|[^\\/]+)/);
    if (!inNodeModules && !pkgMatch) return false;
    const pkg = pkgMatch ? pkgMatch[1].replace(/\\/g, '/') : 'unknown';

    const nested = /[\\/]Guru Tech[\\/]node_modules[\\/]/.test(msg + ' ' + String(err.url || '').replace(/%20/g, ' '));
    if (nested) {
        printGuide('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐏𝐑𝐎𝐁𝐋𝐄𝐌', [
            ['Problem', 'A half-installed node_modules folder is inside "Guru Tech"', C.r],
            ['Package', pkg],
            ['Step 1', 'Open the "Guru Tech" folder'],
            ['Step 2', 'Delete the node_modules folder inside it (and package-lock.json if there)'],
            ['Step 3', 'Restart the server. The main node_modules will be used'],
        ]);
    } else {
        printGuide('𝐈𝐍𝐒𝐓𝐀𝐋𝐋 𝐏𝐑𝐎𝐁𝐋𝐄𝐌', [
            ['Problem', 'A required package is missing or its install was cut short', C.r],
            ['Package', pkg],
            ['Step 1', 'Make sure the server has free disk space'],
            ['Step 2', 'Delete node_modules and package-lock.json in the main folder'],
            ['Step 3', 'Restart the server so it installs the packages again'],
        ]);
    }
    return true;
}

try {
    await import('dotenv/config');
    process.chdir(applicationRoot);
    await import(new URL('./Guru Tech/index.js', import.meta.url));
} catch (err) {
    if (explainInstallError(err)) {
        process.exit(1);
    }
    throw err;
}
