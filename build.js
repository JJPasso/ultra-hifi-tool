/**
 * Manual build script — copies Electron binary + app files into a standalone folder.
 * Avoids the rename issues caused by antivirus/OneDrive.
 */
const fs = require('fs');
const path = require('path');

const electronPath = require('electron');
const electronDir = path.dirname(electronPath);

const outDir = path.join(__dirname, 'dist', 'DJMixerPro-win32-x64');
const resourcesDir = path.join(outDir, 'resources');
const appDir = path.join(resourcesDir, 'app');

// Files to include in the app
const appFiles = [
  'main.js',
  'preload.js',
  'package.json',
];
const appDirs = ['src'];

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

console.log('Building DJ Mixer Pro...');
console.log('Electron dir:', electronDir);

// 1. Create output directory
fs.mkdirSync(outDir, { recursive: true });

// 2. Copy Electron binaries
console.log('Copying Electron binaries...');
copyDirSync(electronDir, outDir);

// 3. Rename electron.exe to DJ Mixer Pro.exe
const electronExe = path.join(outDir, 'electron.exe');
const appExe = path.join(outDir, 'DJ Mixer Pro.exe');
if (fs.existsSync(electronExe)) {
  if (fs.existsSync(appExe)) fs.unlinkSync(appExe);
  fs.renameSync(electronExe, appExe);
  console.log('Renamed electron.exe -> DJ Mixer Pro.exe');
}

// 4. Create app directory in resources
fs.mkdirSync(appDir, { recursive: true });

// 5. Copy app files
console.log('Copying app files...');
for (const file of appFiles) {
  const src = path.join(__dirname, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(appDir, file));
    console.log('  ', file);
  }
}

for (const dir of appDirs) {
  const src = path.join(__dirname, dir);
  if (fs.existsSync(src)) {
    copyDirSync(src, path.join(appDir, dir));
    console.log('  ', dir + '/');
  }
}

// 6. Install production dependencies (music-metadata) into the app folder
console.log('Installing production dependencies...');
fs.copyFileSync(path.join(__dirname, 'package-lock.json'), path.join(appDir, 'package-lock.json'));
require('child_process').execSync('npm ci --omit=dev --no-audit --no-fund', { cwd: appDir, stdio: 'inherit' });

console.log('');
console.log('Build complete!');
console.log('Output:', outDir);
console.log('Executable:', appExe);
