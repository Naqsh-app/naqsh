// Commands of the AI can change only project/, temporary folders and a package cache of our own. On Linux, with confine.c.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, realpath } from 'node:fs/promises'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, delimiter, dirname, join, sep } from 'node:path'
import { app } from 'electron'

// Compiled next to out/main. In an installed app it lies outside the archive, because the system has to run it. The variable is for tests.
const PROGRAM = (!app.isPackaged && process.env.NAQSH_CONFINE) || join(import.meta.dirname, '../confine').replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)

// Below the home folder. Keys, sign-ins, browsers, mail, passwords, what you typed in a terminal, and the start files of shells, where many people keep keys.
const SECRET = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.oci', '.netrc', '.npmrc', '.yarnrc.yml', '.pypirc', '.git-credentials', '.pgpass', '.my.cnf', '.vault-token', '.password-store', '.pki',
  '.mozilla', '.config/mozilla', '.librewolf', '.local/share/torbrowser', '.thunderbird', '.local/share/evolution', '.var/app', 'snap', '.local/share/keyrings', '.local/share/kwalletd', '.local/share/TelegramDesktop', '.cargo/credentials.toml', '.cargo/credentials', '.gem/credentials', '.terraform.d', '.databrickscfg', '.boto', '.s3cfg',
  '.pi', '.claude', '.claude.json', '.codex', '.gemini', '.copilot', '.cursor', '.continue', '.aider.conf.yml', '.local/share/opencode', '.cache/huggingface/token', '.huggingface', '.kaggle', '.ollama/id_ed25519',
  '.bashrc', '.bash_profile', '.bash_login', '.bash_aliases', '.profile', '.zshrc', '.zshenv', '.zprofile', '.zlogin', '.env', '.envrc', '.config/fish', '.config/nushell', '.config/environment.d',
  '.composer/auth.json', '.subversion/auth', '.putty', '.Xauthority', '.electrum', '.bitcoin', '.ethereum', '.config/solana', '.config/pypoetry/auth.toml', '.config/filezilla', '.config/remmina', '.local/share/remmina', '.config/sops', '.config/containers/auth.json', '.m2/settings.xml', '.gradle/gradle.properties', '.nuget/NuGet', '.android/adbkey',
  '.local/share/jupyter/runtime', // with a key from here a command could let a running notebook do the work, outside
  '.config/opencode', '.config/io.datasette.llm',
  '.bash_history', '.zsh_history', '.local/share/zsh', '.lesshst', '.viminfo', '.python_history', '.node_repl_history', '.psql_history', '.mysql_history', '.local/share/fish',
  ...['naqsh', 'NAQSH', 'VSPrompt', 'gcloud', 'gh', 'glab-cli', 'hub', 'git/credentials', 'github-copilot', 'rclone', 'op', '1Password', 'Bitwarden', 'KeePassXC', 'keepassxc', 'doctl', 'heroku', 'configstore', 'google-chrome', 'chromium', 'BraveSoftware', 'microsoft-edge', 'vivaldi',
    'opera', 'Slack', 'discord', 'Signal', 'Element', 'Code', 'VSCodium', 'Cursor', 'Windsurf', 'Antigravity', 'JetBrains', 'Claude', 'Codex', 'evolution', 'goa-1.0'].map((name) => `.config/${name}`),
  ...['google-chrome', 'chromium', 'mozilla', 'BraveSoftware', 'microsoft-edge', 'evolution'].map((name) => `.cache/${name}`)]
// Nothing else in /dev: a terminal in there gives what you type in it, passwords too, and a camera its picture.
const DEVICES = ['null', 'zero', 'full', 'random', 'urandom', 'tty', 'dri', 'kfd', 'nvidia0', 'nvidia1', 'nvidia2', 'nvidia3', 'nvidiactl', 'nvidia-uvm', 'nvidia-modeset']

const below = (path: string, root: string): boolean => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
const real = (path: string): Promise<string> => realpath(path).catch(() => path)
/** Also what programs leave beside it: .bashrc.save, .bash_history-123.tmp, google-chrome-beta. */
const hides = (secret: string, path: string): boolean => path.startsWith(secret) && !/^[a-z\d]/i.test(path.slice(secret.length))

let known: Promise<boolean> | null = null
/** Tries it once, for real: the program must be there, and the kernel must be new enough. */
export const canConfine = (): Promise<boolean> => (known ??= process.platform === 'linux' && existsSync(PROGRAM)
  ? new Promise((done) => execFile(PROGRAM, ['--check'], { timeout: 5000 }, (error) => done(!error))) : Promise.resolve(false))

/** Everything that can be read without opening a secret: whole folders where possible, else their parts. Links are left out, what they point to is not. */
export async function readable(secrets: string[], at = '/'): Promise<string[]> {
  if (secrets.some((s) => hides(s, at))) return []
  if (!secrets.some((s) => below(s, at))) return [at]
  const entries = await readdir(at, { withFileTypes: true }).catch(() => [])
  return (await Promise.all(entries.filter((e) => !e.isSymbolicLink()).map((e) => readable(secrets, join(at, e.name))))).flat()
}

// Below the home folder: compilers, languages and their packages. A command that nobody looked at may read these, and nothing else of yours.
const TOOLS = ['.nvm', '.fnm', '.volta', '.pyenv', '.rbenv', '.asdf', '.cargo/bin', '.cargo/registry', '.rustup', '.local/bin', '.local/lib', '.local/pipx', '.deno', '.bun', '.sdkman', '.platformio', '.arduino15', 'Arduino/libraries', '.espressif', '.dotnet', '.nuget',
  'miniconda3', 'anaconda3', 'miniforge3', 'go', '.gitconfig', '.config/git']
/** Where the programs in the PATH really are: a link in ~/.local/bin often leads to a whole folder that the program needs. */
async function tools(home: string): Promise<string[]> {
  const inHome = (path: string): boolean => path !== home && below(path, home)
  const root = (path: string): string => { const up = dirname(path); return basename(path) === 'bin' && inHome(up) && up !== join(home, '.local') ? up : path }
  const folders = [...new Set((process.env.PATH ?? '').split(delimiter))].filter((path) => path.startsWith(sep))
  const links = await Promise.all(folders.filter((path) => below(path, home)).map(async (path) => Promise.all((await readdir(path, { withFileTypes: true }).catch(() => [])).filter((e) => e.isSymbolicLink()).slice(0, 500).map((e) => real(join(path, e.name))))))
  const programs = links.flat().filter(inHome).map((file) => (basename(dirname(file)) === 'bin' ? root(dirname(file)) : file))
  return [...new Set([...TOOLS.map((name) => join(home, name)), ...(await Promise.all(folders.map(real))).filter(inHome).map(root), ...programs])]
}

export interface Confined { file: string; args: string[]; env: Record<string, string> }
/** How to start a shell command confined to this folder. null: not possible here, and the user must be told so before.
 *  locked: for a command that nobody was asked about. It has no network, and of your own files it reads only this folder. */
export async function confined(command: string, folder: string, locked = false): Promise<Confined | null> {
  if (!(await canConfine())) return null
  const home = await real(homedir())
  // Each project has its own: a bad package in one could change what the next one installs.
  const cache = join(process.env.XDG_CACHE_HOME ?? join(home, '.cache'), 'naqsh', createHash('sha256').update(folder).digest('hex').slice(0, 12))
  await mkdir(cache, { recursive: true })
  const secrets = [...new Set((await Promise.all([...SECRET.map((name) => join(home, name)), app.getPath('userData'), `/run/user/${userInfo().uid}`, '/dev'].map(async (path) => [path, await real(path)]))).flat())]
  const write = await Promise.all([folder, cache, tmpdir(), '/tmp', '/var/tmp', '/dev/shm'].map(real))
  // A project folder that is a link to your home folder would open everything again.
  if (secrets.some((s) => below(s, write[0]!) && existsSync(s))) return null
  const read = locked ? [...await readable([...secrets, home, '/home', '/root', '/mnt', '/media', '/run/media']), ...(await Promise.all((await tools(home)).filter((path) => existsSync(path)).map((path) => readable(secrets, path)))).flat()] : await readable(secrets)
  const each = (flag: string, paths: string[]): string[] => [...new Set(paths)].flatMap((path) => [flag, path])
  return {
    file: PROGRAM,
    args: [...(locked ? ['-n'] : []), '-l', '/', ...each('-r', read), ...each('-w', write), ...each('-d', DEVICES.map((name) => `/dev/${name}`)), '--', '/bin/sh', '-c', command],
    // Your own caches and settings of package managers stay closed: a bad package there would come back later, outside.
    env: { XDG_CACHE_HOME: cache, npm_config_cache: join(cache, 'npm'), npm_config_userconfig: join(cache, 'npmrc'), PIP_CACHE_DIR: join(cache, 'pip'), UV_CACHE_DIR: join(cache, 'uv'), YARN_CACHE_FOLDER: join(cache, 'yarn'), npm_config_store_dir: join(cache, 'pnpm'), COREPACK_HOME: join(cache, 'corepack'),
      GOPATH: join(cache, 'go'), GRADLE_USER_HOME: join(cache, 'gradle'), MPLCONFIGDIR: join(cache, 'matplotlib') },
  }
}
