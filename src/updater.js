const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const { app, net, shell } = require('electron');

// Pas d'electron-updater : sur macOS il exige une signature Developer ID.
// On interroge simplement la derniere release GitHub et on telecharge
// l'installeur adapte, que l'utilisateur lance lui-meme.
const LATEST_RELEASE = 'https://api.github.com/repos/Brangerieau/medias-rename/releases/latest';

const parseVersion = (version) => String(version)
    .replace(/^v/, '')
    .split(/[.-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0);

const isNewer = (candidate, current) => {
    const a = parseVersion(candidate);
    const b = parseVersion(current);

    for (let index = 0; index < 3; index += 1) {
        if (a[index] !== b[index]) {
            return a[index] > b[index];
        }
    }

    return false;
};

// electron-builder suffixe le .dmg arm64 par « -arm64 » et laisse le x64 sans
// suffixe ; sous Linux on reprend le format avec lequel l'app a ete installee.
const pickAsset = (assets) => {
    const named = (predicate) => assets.find((asset) => predicate(asset.name.toLowerCase()));

    switch (process.platform) {
        case 'darwin':
            return process.arch === 'arm64'
                ? named((name) => name.endsWith('-arm64.dmg'))
                : named((name) => name.endsWith('.dmg') && !name.includes('arm64'));
        case 'win32':
            return named((name) => name.endsWith('.exe'));
        case 'linux':
            return process.env.APPIMAGE
                ? named((name) => name.endsWith('.appimage'))
                : named((name) => name.endsWith('.deb'));
        default:
            return undefined;
    }
};

let pending = null;

const checkForUpdate = async () => {
    // En developpement la version de package.json ne veut rien dire.
    if (!app.isPackaged) {
        return null;
    }

    try {
        const response = await net.fetch(LATEST_RELEASE, {
            headers: { Accept: 'application/vnd.github+json' },
        });

        if (!response.ok) {
            return null;
        }

        const release = await response.json();

        if (!isNewer(release.tag_name, app.getVersion())) {
            return null;
        }

        const asset = pickAsset(release.assets ?? []);

        pending = asset === undefined ? null : asset;

        return {
            version: String(release.tag_name).replace(/^v/, ''),
            downloadable: pending !== null,
            page: release.html_url,
        };
    } catch {
        // Hors ligne ou API indisponible : on n'embete pas l'utilisateur.
        return null;
    }
};

const downloadUpdate = async (onProgress) => {
    if (pending === null) {
        throw new Error('Aucune mise à jour à télécharger.');
    }

    const asset = pending;
    const target = path.join(app.getPath('downloads'), asset.name);
    const response = await net.fetch(asset.browser_download_url);

    if (!response.ok || response.body === null) {
        throw new Error(`Téléchargement impossible (HTTP ${response.status}).`);
    }

    const total = Number(response.headers.get('content-length')) || asset.size || 0;
    let received = 0;

    const body = Readable.fromWeb(response.body);

    body.on('data', (chunk) => {
        received += chunk.length;

        if (total > 0) {
            onProgress(Math.min(1, received / total));
        }
    });

    const partial = `${target}.part`;

    await pipeline(body, fs.createWriteStream(partial));
    await fs.promises.rename(partial, target);

    if (process.platform === 'linux') {
        if (target.toLowerCase().endsWith('.appimage')) {
            await fs.promises.chmod(target, 0o755);
        }

        shell.showItemInFolder(target);

        return { path: target, quit: false };
    }

    // macOS monte le .dmg, Windows lance l'installeur NSIS : ce dernier doit
    // pouvoir remplacer l'executable, d'ou la fermeture de l'app.
    const error = await shell.openPath(target);

    if (error !== '') {
        shell.showItemInFolder(target);
    }

    return { path: target, quit: process.platform === 'win32' && error === '' };
};

module.exports = { checkForUpdate, downloadUpdate };
