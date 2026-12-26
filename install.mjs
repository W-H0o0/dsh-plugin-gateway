#!/usr/bin/env node
/**
 * Safe, BOM-free installer / uninstaller for dsh-plugin-gateway.
 *
 * Usage:
 *   node install.mjs                       # install into ~/.dsh/profiles/desktop
 *   node install.mjs --profile web         # install into ~/.dsh/profiles/web
 *   node install.mjs --profile-dir <path>  # install into a custom profile dir
 *   node install.mjs --uninstall           # remove from profile cleanly
 *   node install.mjs --fix-bom             # strip UTF-8 BOM from profile package.json only
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_NAME = 'dsh-plugin-gateway';
const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    profile: 'desktop',
    profileDir: '',
    uninstall: false,
    fixBom: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--profile' && argv[i + 1]) {
      opts.profile = argv[++i];
    } else if (a === '--profile-dir' && argv[i + 1]) {
      opts.profileDir = argv[++i];
    } else if (a === '--uninstall' || a === '--remove') {
      opts.uninstall = true;
    } else if (a === '--fix-bom') {
      opts.fixBom = true;
    } else if (a === '-h' || a === '--help') {
      opts.help = true;
    }
  }
  return opts;
}

function readJsonStripBom(file) {
  const rawBuf = fs.readFileSync(file);
  const hadBom =
    rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf;
  const text = rawBuf.toString('utf8').replace(/^\uFEFF/, '');
  return { hadBom, data: JSON.parse(text) };
}

function writeJsonNoBomAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8' });
  fs.renameSync(tmp, file);
}

function backupFile(file, tag) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const bak = `${file}.bak-${tag}-${stamp}`;
  fs.copyFileSync(file, bak);
  return bak;
}

function removeLinkIfPresent(linkPath) {
  try {
    const st = fs.lstatSync(linkPath);
    if (st.isSymbolicLink()) {
      fs.unlinkSync(linkPath);
    } else if (st.isDirectory()) {
      fs.rmSync(linkPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(linkPath);
    }
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

function ensurePluginLink(profileDir, targetDir) {
  const nmDir = path.join(profileDir, 'node_modules');
  fs.mkdirSync(nmDir, { recursive: true });
  const linkPath = path.join(nmDir, PLUGIN_NAME);
  removeLinkIfPresent(linkPath);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(targetDir, linkPath, linkType);
  return linkPath;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        'dsh-plugin-gateway BOM-free installer',
        '',
        'Usage:',
        '  node install.mjs [--profile desktop|web] [--profile-dir <dir>]',
        '  node install.mjs --uninstall [--profile desktop|web] [--profile-dir <dir>]',
        '  node install.mjs --fix-bom [--profile desktop|web] [--profile-dir <dir>]',
      ].join('\n')
    );
    return;
  }

  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const profileDir = opts.profileDir
    ? path.resolve(opts.profileDir)
    : path.join(dshHome, 'profiles', opts.profile);
  const pkgPath = path.join(profileDir, 'package.json');

  if (!fs.existsSync(pkgPath)) {
    console.error(`[dsh-plugin-gateway] Profile package.json not found: ${pkgPath}`);
    console.error('Hint: pass --profile web or --profile-dir <path-to-profile>');
    process.exit(1);
  }

  const { hadBom, data: pkg } = readJsonStripBom(pkgPath);

  if (opts.fixBom) {
    if (hadBom) {
      const bak = backupFile(pkgPath, 'pre-fix-bom');
      writeJsonNoBomAtomic(pkgPath, pkg);
      console.log(`[dsh-plugin-gateway] Stripped UTF-8 BOM from ${pkgPath} (backup: ${bak})`);
    } else {
      console.log(`[dsh-plugin-gateway] No UTF-8 BOM found in ${pkgPath} (already clean UTF-8)`);
    }
    return;
  }

  if (opts.uninstall) {
    const bak = backupFile(pkgPath, 'pre-uninstall-gateway');
    if (pkg.dependencies && typeof pkg.dependencies === 'object') {
      delete pkg.dependencies[PLUGIN_NAME];
    }
    if (Array.isArray(pkg?.dsh?.profile?.bundles)) {
      pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((item) => {
        if (typeof item === 'string') return item !== PLUGIN_NAME;
        if (Array.isArray(item)) return item[0] !== PLUGIN_NAME;
        return item?.name !== PLUGIN_NAME && item?.package !== PLUGIN_NAME;
      });
    }
    writeJsonNoBomAtomic(pkgPath, pkg);
    const linkPath = path.join(profileDir, 'node_modules', PLUGIN_NAME);
    const removedLink = removeLinkIfPresent(linkPath);
    console.log(`[dsh-plugin-gateway] Uninstalled from ${profileDir}`);
    console.log(`  Backup : ${bak}`);
    console.log(`  Link   : ${removedLink ? 'removed' : 'not present'}`);
    console.log('Restart DSH to complete removal.');
    return;
  }

  // Install
  const bak = backupFile(pkgPath, 'pre-install-gateway');
  pkg.dependencies = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {};
  const forwardTarget = PLUGIN_DIR.replace(/\\/g, '/');
  pkg.dependencies[PLUGIN_NAME] = `link:${forwardTarget}`;

  // Sort dependencies cleanly
  const sortedDeps = {};
  for (const k of Object.keys(pkg.dependencies).sort()) {
    sortedDeps[k] = pkg.dependencies[k];
  }
  pkg.dependencies = sortedDeps;

  pkg.dsh = pkg.dsh && typeof pkg.dsh === 'object' ? pkg.dsh : {};
  pkg.dsh.profile = pkg.dsh.profile && typeof pkg.dsh.profile === 'object' ? pkg.dsh.profile : {};
  pkg.dsh.profile.bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
  const alreadyInBundles = pkg.dsh.profile.bundles.some((item) => {
    if (typeof item === 'string') return item === PLUGIN_NAME;
    if (Array.isArray(item)) return item[0] === PLUGIN_NAME;
    return item?.name === PLUGIN_NAME || item?.package === PLUGIN_NAME;
  });
  if (!alreadyInBundles) {
    pkg.dsh.profile.bundles.push(PLUGIN_NAME);
  }

  writeJsonNoBomAtomic(pkgPath, pkg);
  const linkPath = ensurePluginLink(profileDir, PLUGIN_DIR);

  console.log(`[dsh-plugin-gateway] Installed cleanly into ${profileDir} (UTF-8 without BOM)`);
  if (hadBom) console.log('  Note   : Existing UTF-8 BOM in package.json was automatically stripped.');
  console.log(`  Backup : ${bak}`);
  console.log(`  Link   : ${linkPath} -> ${PLUGIN_DIR}`);
  console.log(`  Dep    : "${PLUGIN_NAME}": "${pkg.dependencies[PLUGIN_NAME]}"`);
  console.log('Next step: restart DSH, then open the "插件网关" sidebar panel.');
}

main();
