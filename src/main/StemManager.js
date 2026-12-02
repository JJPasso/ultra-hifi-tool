/**
 * StemManager — Separates audio tracks into stems using Demucs.
 *
 * Stems: vocals, drums, bass, other
 * Uses htdemucs model via CLI: python -m demucs
 * Caches results in <userData>/stems/<trackHash>/
 */
const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Find python executable
function findPython() {
  const candidates = ['python', 'python3'];
  const localAppData = process.env.LOCALAPPDATA || '';
  if (localAppData) {
    try {
      const pyDir = path.join(localAppData, 'Python');
      if (fs.existsSync(pyDir)) {
        for (const entry of fs.readdirSync(pyDir)) {
          const exe = path.join(pyDir, entry, 'python.exe');
          if (fs.existsSync(exe)) candidates.unshift(exe);
        }
      }
    } catch (_e) {}
    try {
      const progDir = path.join(localAppData, 'Programs', 'Python');
      if (fs.existsSync(progDir)) {
        for (const entry of fs.readdirSync(progDir)) {
          const exe = path.join(progDir, entry, 'python.exe');
          if (fs.existsSync(exe)) candidates.unshift(exe);
        }
      }
    } catch (_e) {}
  }
  for (const c of candidates) {
    if (c.includes(path.sep) && fs.existsSync(c)) return c;
  }
  return 'python';
}

const PYTHON_PATH = findPython();
const STEM_NAMES = ['vocals', 'drums', 'bass', 'other'];

// Find ffmpeg (needed to convert webm to wav for demucs)
function findFfmpeg() {
  // Check imageio_ffmpeg bundled binary
  try {
    const result = execSync(`${PYTHON_PATH} -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"`, { encoding: 'utf-8', timeout: 10000 }).trim();
    if (result && fs.existsSync(result)) return result;
  } catch (_e) {}

  // Check common locations
  const localAppData = process.env.LOCALAPPDATA || '';
  if (localAppData) {
    try {
      const pyDir = path.join(localAppData, 'Python');
      if (fs.existsSync(pyDir)) {
        for (const entry of fs.readdirSync(pyDir)) {
          const scriptsDir = path.join(pyDir, entry, 'Scripts');
          const ffmpegExe = path.join(scriptsDir, 'ffmpeg.exe');
          if (fs.existsSync(ffmpegExe)) return ffmpegExe;
          // Also check Lib/site-packages/imageio_ffmpeg/binaries
          const imgioDir = path.join(pyDir, entry, 'Lib', 'site-packages', 'imageio_ffmpeg', 'binaries');
          if (fs.existsSync(imgioDir)) {
            for (const f of fs.readdirSync(imgioDir)) {
              if (f.startsWith('ffmpeg') && f.endsWith('.exe')) return path.join(imgioDir, f);
            }
          }
        }
      }
    } catch (_e) {}
  }
  return 'ffmpeg';
}

const FFMPEG_PATH = findFfmpeg();

class StemManager {
  /**
   * @param {string} stemsDir - Base directory for cached stems
   */
  constructor(stemsDir) {
    this.stemsDir = stemsDir;
    this.activeProcesses = new Map(); // trackHash -> ChildProcess
    this.onProgress = null;  // (trackPath, percent, status) => void
    this.onComplete = null;  // (trackPath, stems) => void
    this.onError = null;     // (trackPath, error) => void

    if (!fs.existsSync(stemsDir)) {
      fs.mkdirSync(stemsDir, { recursive: true });
    }
  }

  /**
   * Get a hash for a track file (for cache key).
   */
  _hashTrack(filePath) {
    const stat = fs.statSync(filePath);
    const key = `${filePath}|${stat.size}|${stat.mtimeMs}`;
    return crypto.createHash('md5').update(key).digest('hex').slice(0, 12);
  }

  /**
   * Get the cache directory for a track's stems.
   */
  _getCacheDir(filePath) {
    const hash = this._hashTrack(filePath);
    const name = path.basename(filePath, path.extname(filePath)).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    return path.join(this.stemsDir, `${name}_${hash}`);
  }

  /**
   * Check if stems are already cached for a track.
   * @returns {{ cached: boolean, stems: Object<string, string> | null }}
   */
  checkCache(filePath) {
    const cacheDir = this._getCacheDir(filePath);
    if (!fs.existsSync(cacheDir)) return { cached: false, stems: null };

    const stems = {};
    for (const stem of STEM_NAMES) {
      // Demucs outputs as WAV by default
      const stemFile = path.join(cacheDir, `${stem}.wav`);
      if (fs.existsSync(stemFile)) {
        stems[stem] = stemFile;
      }
    }

    const allPresent = STEM_NAMES.every(s => stems[s]);
    return { cached: allPresent, stems: allPresent ? stems : null };
  }

  /**
   * Separate a track into stems using Demucs.
   * @param {string} filePath - Absolute path to the audio file
   * @returns {Promise<Object<string, string>>} Map of stem name -> file path
   */
  async separate(filePath) {
    // Check cache first
    const cache = this.checkCache(filePath);
    if (cache.cached) {
      console.log('[StemManager] Using cached stems for:', filePath);
      this.onComplete?.(filePath, cache.stems);
      return cache.stems;
    }

    const cacheDir = this._getCacheDir(filePath);
    fs.mkdirSync(cacheDir, { recursive: true });

    // Convert to WAV if needed (demucs can't read webm/opus without ffmpeg in PATH)
    let inputFile = filePath;
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.webm' || ext === '.opus') {
      console.log('[StemManager] Converting to WAV first...');
      this.onProgress?.(filePath, 0, 'converting');
      inputFile = await this._convertToWav(filePath, cacheDir);
      this.onProgress?.(filePath, 5, 'starting separation');
    }

    console.log('[StemManager] Separating stems for:', inputFile);
    this.onProgress?.(filePath, 5, 'separating');

    return new Promise((resolve, reject) => {
      // Run demucs via our patched wrapper script
      const wrapperScript = path.join(__dirname, 'run_demucs.py');
      console.log('[StemManager] Wrapper script:', wrapperScript, 'exists:', fs.existsSync(wrapperScript));
      console.log('[StemManager] Output dir:', cacheDir);
      console.log('[StemManager] Input file:', inputFile, 'exists:', fs.existsSync(inputFile));
      const args = [
        wrapperScript,
        '-n', 'htdemucs',
        '--out', cacheDir,
        '--filename', '{stem}.{ext}',
        inputFile
      ];

      const proc = spawn(PYTHON_PATH, args, {
        env: { ...process.env, PATH: path.dirname(FFMPEG_PATH) + path.delimiter + (process.env.PATH || '') }
      });
      this.activeProcesses.set(filePath, proc);

      let stderrBuf = '';
      let progressEstimate = 0;

      let allStdout = '';
      let allStderr = '';

      proc.stderr.on('data', (data) => {
        const chunk = data.toString();
        allStderr += chunk;
        stderrBuf += chunk;
        const lines = stderrBuf.split('\r');
        stderrBuf = lines.pop() || '';

        for (const line of lines) {
          const match = line.match(/(\d+)%\|/);
          if (match) {
            const pct = parseInt(match[1]);
            if (pct > progressEstimate) {
              progressEstimate = pct;
              this.onProgress?.(filePath, pct, 'separating');
            }
          }
        }
      });

      // Collect stem file paths from stdout STEM_FILE: markers
      const stemFiles = {};

      proc.stdout.on('data', (data) => {
        const line = data.toString();
        allStdout += line;

        // Parse STEM_FILE:<path> lines from the wrapper script
        const matches = line.matchAll(/STEM_FILE:(.+)/g);
        for (const m of matches) {
          const stemPath = m[1].trim();
          const base = path.basename(stemPath, '.wav');
          if (STEM_NAMES.includes(base)) {
            stemFiles[base] = stemPath;
            console.log('[StemManager] Got stem file:', base, stemPath);
          }
        }

        if (line.includes('STEM_FILE') || line.includes('STEM_DONE')) {
          progressEstimate = 98;
          this.onProgress?.(filePath, 98, 'finalizing');
        }
      });

      proc.on('error', (err) => {
        this.activeProcesses.delete(filePath);
        const msg = `Failed to run demucs: ${err.message}`;
        console.error('[StemManager]', msg);
        this.onError?.(filePath, msg);
        reject(new Error(msg));
      });

      proc.on('close', (code) => {
        this.activeProcesses.delete(filePath);
        console.log('[StemManager] Exited code:', code, 'stems found:', Object.keys(stemFiles));

        if (code !== 0) {
          const msg = `Demucs exited with code ${code}`;
          console.error('[StemManager]', msg, allStderr.slice(-300));
          this.onError?.(filePath, msg);
          reject(new Error(msg));
          return;
        }

        // Copy stem files to cache root for easy access
        const stems = {};
        for (const [name, srcPath] of Object.entries(stemFiles)) {
          const dest = path.join(cacheDir, `${name}.wav`);
          if (srcPath !== dest) {
            try { fs.copyFileSync(srcPath, dest); } catch (_e) {}
          }
          stems[name] = dest;
        }

        // Fallback: try walking the directory
        if (Object.keys(stems).length < STEM_NAMES.length) {
          const found = this._findOutputStems(cacheDir);
          if (found) Object.assign(stems, found);
        }

        if (Object.keys(stems).length === STEM_NAMES.length) {
          console.log('[StemManager] Stems ready:', Object.keys(stems));

          // Index stems in the library so they appear in the Local tab
          if (this.indexer) {
            const trackName = path.basename(filePath, path.extname(filePath));
            for (const [stemName, stemPath] of Object.entries(stems)) {
              this.indexer.addTrack(stemPath, {
                title: `${trackName} [${stemName.toUpperCase()}]`,
                artist: 'Stem',
                source: 'stem',
                sourceUrl: filePath,
              });
            }
          }

          this.onProgress?.(filePath, 100, 'complete');
          this.onComplete?.(filePath, stems);
          resolve(stems);
        } else {
          const msg = 'Demucs completed but output files not found';
          console.error('[StemManager]', msg, 'found:', Object.keys(stems));
          this.onError?.(filePath, msg);
          reject(new Error(msg));
        }
      });
    });
  }

  /**
   * Convert a file to WAV using ffmpeg.
   */
  _convertToWav(filePath, cacheDir) {
    return new Promise((resolve, reject) => {
      const wavPath = path.join(cacheDir, '_input.wav');
      if (fs.existsSync(wavPath)) { resolve(wavPath); return; }

      const args = ['-i', filePath, '-ar', '44100', '-ac', '2', '-y', wavPath];
      const proc = spawn(FFMPEG_PATH, args);

      proc.on('error', (err) => reject(new Error(`ffmpeg error: ${err.message}`)));
      proc.on('close', (code) => {
        if (code === 0 && fs.existsSync(wavPath)) resolve(wavPath);
        else reject(new Error(`ffmpeg exited with code ${code}`));
      });
    });
  }

  /**
   * Find the output stem files from demucs.
   * Demucs creates: <out>/htdemucs/<trackname>/<stem>.wav
   * We need to find them and move/link to our cache structure.
   */
  _findOutputStems(cacheDir) {
    const stems = {};
    console.log('[StemManager] Looking for stems in:', cacheDir);

    // Direct check: stems might be right in cacheDir
    for (const stem of STEM_NAMES) {
      const direct = path.join(cacheDir, `${stem}.wav`);
      if (fs.existsSync(direct)) { stems[stem] = direct; console.log('[StemManager] Found direct:', direct); }
    }
    if (Object.keys(stems).length === STEM_NAMES.length) return stems;

    // Walk subdirectories to find them
    try {
      const walk = (dir) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.isFile()) {
            const base = path.basename(entry.name, '.wav');
            if (STEM_NAMES.includes(base) && entry.name.endsWith('.wav')) {
              const dest = path.join(cacheDir, `${base}.wav`);
              console.log('[StemManager] Found nested:', full, '-> copying to', dest);
              if (full !== dest) {
                fs.copyFileSync(full, dest);
              }
              stems[base] = dest;
            }
          }
        }
      };
      walk(cacheDir);
    } catch (_e) {}

    return Object.keys(stems).length === STEM_NAMES.length ? stems : null;
  }

  /**
   * Cancel an active separation.
   */
  cancel(filePath) {
    const proc = this.activeProcesses.get(filePath);
    if (proc) {
      try { proc.kill('SIGTERM'); } catch (_e) {}
      this.activeProcesses.delete(filePath);
      return true;
    }
    return false;
  }

  /**
   * Check if demucs is installed.
   */
  checkInstalled() {
    return new Promise((resolve) => {
      const wrapperScript = path.join(__dirname, 'run_demucs.py');
      const proc = spawn(PYTHON_PATH, [wrapperScript, '--help']);
      proc.on('error', () => resolve({ installed: false }));
      proc.on('close', (code) => {
        resolve({ installed: code === 0 });
      });
    });
  }
}

module.exports = { StemManager, STEM_NAMES };
