// Files in the project that usually hold keys, such as .env. The file tools never open them, but a command can. So a command in
// such a project is always a question, and what it prints is searched for the keys in them before the model gets it.
import { constants, type Dirent } from 'node:fs'
import { createHash } from 'node:crypto'
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { redact } from '../keys'
import { KEY_NAME, runCommand, secretName } from './files'
import type { Confined } from './confine'

// What others wrote and what is made again and again. Keys in here belong to examples and tests, not to you.
const SKIP = new Set(['node_modules', '__pycache__', '.venv', 'venv', 'site-packages', '.tox', '.pio', 'managed_components', '_deps', 'vendor', 'target', 'Pods', 'bower_components', '.gradle'])
const MOST_FOLDERS = 20_000, MOST = 400_000, DEEPEST = 60, LARGEST = 256_000
/** Names that hold keys only sometimes. The file tools may open these, with the keys hidden. They count here when there is a key in them. */
const SOMETIMES = /^((secrets?|credentials?|config\.secret|arduino_secrets)\.(h|hpp|py|js|mjs|cjs|ts|rb|go|java|php)|(token|tokens|auth)\.json|terraform\.tfstate(\.backup)?)$/i
/** Shown in place of a key. Not [key]: that stands in ordinary programs, as in list[key]. */
export const HIDDEN_KEY = '[hidden key]'

export interface KeyFiles { files: string[]; sure: string[]; values: string[]; unsure: string } // unsure: why we could not look at everything

async function beginning(file: string): Promise<string | null> {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(() => null) // a named pipe would keep us waiting for ever
  if (!handle) return null
  try {
    if (!(await handle.stat()).isFile()) return null
    const bytes = Buffer.alloc(LARGEST), { bytesRead } = await handle.read(bytes, 0, LARGEST, 0)
    return bytes.toString('utf8', 0, bytesRead)
  } catch { return null } finally { await handle.close() }
}
/** Many projects have an .npmrc, a certificate or an empty .env without any key in it. Those are no reason to ask. */
function holdsNone(name: string, text: string | null): boolean {
  if (text === null) return false
  if (/^\.npmrc$/i.test(name)) return !/_auth|_password|token/i.test(text)
  if (/\.pem$/i.test(name)) return /-----BEGIN /.test(text) && !/PRIVATE KEY/.test(text)
  if (/\.key$/i.test(name)) return text.startsWith('PK') || text === '\0' // slides of Keynote
  if (/env/i.test(name)) return !/^[^#\n=]*=[ \t]*["']?[^\s"'#]/m.test(text)
  return false
}

const SETTING = /_(MODEL|NAME|TYPE|PATH|FILE|DIR|URL|URI|HOST|PORT|LENGTH|SIZE|TTL|EXPIRY|EXPIRES|EXPIRES_IN|ENABLED|ALGORITHM|REGION|COUNT|LIMIT|PREFIX|HEADER|DOMAIN|SAMESITE|SECURE|HTTPONLY|ISSUER|AUDIENCE|LABEL|HINT|VERSION)$|MAX_.*TOKENS$/i
/** All of it is a place to fill in: {password}, ${PASS}, <key>, %s, $PASS, ***, your-key-here. One such sign inside a real password is normal. */
const PLACE = /^(\{[^}]*\}+|\$\{[^}]*\}?|\$\([^)]*\)|<[^>]*>|%[sd]|%\(\w+\)s|\$([A-Z_][A-Z\d_]*|[a-z_]+)|[*.]{3,}|[xX]{4,}|(your|put|change|enter|insert|replace)([-_ ][a-z]+)+|changeme|your[a-z]{0,20})$/
const PATH = /^((\.{1,2}|~)\/|\/(etc|home|usr|var|run|opt|tmp|app|root|mnt|secrets?)\/|\/.*\.[a-z]{1,5}$|[a-z]:\\|https?:\/\/)/i // an address with a password in it is found by its own rule
const NAME = /^[A-Z][A-Z\d]*(_[A-Z\d]+)+$/ // os.environ["API_KEY"]
/** Passwords that everybody uses at home. They count as a key, but to hide such a word would spoil every output. */
const USUAL = /^(postgres|mysql|mariadb|mongo|redis|password|passwd|secret|admin|root|test|testing|example|default|user|guest|bearer|basic|true|false|none|null|yes|no|localhost|development|production)$/i
const CODE = /\.(h|hpp|c|cpp|ino|py|js|mjs|cjs|ts|rb|go|java|php)$/i
const signIn = /:\/\/([^\s/:@"'`]{0,200}):([^\s/@"'`]{1,300})@/g, tokenOnly = /:\/\/([^\s/:@"'`]{16,300})@/g
const password = (user: string, word: string): boolean => word.length >= 6 && word !== user && !PLACE.test(word) && !USUAL.test(word)
const token = (word: string): boolean => !PLACE.test(word) && /\d/.test(word) && /[a-z]/i.test(word)

function isKey(name: string, value: string): boolean {
  const spelled = name.replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[.-]/g, '_')
  if (!value || PLACE.test(value)) return false
  if (/WEBHOOK/i.test(spelled) && value.length >= 20) return true
  if (SETTING.test(spelled) || PATH.test(value) || NAME.test(value)) return false
  const pass = /pass(word|phrase|wd)?$|(^|_)(pwd|pin|psk)$/i.test(spelled)
  if (/^(true|false|null|none|yes|no|bearer|basic)$/i.test(value) || (!pass && /^[\d._-]+$/.test(value))) return false
  if (pass || KEY_NAME.test(spelled) || /secret$|token$|apikey$/i.test(name)) return true
  return /^[\w+=~.-]{24,}$/.test(value) && token(value) && (value.match(/[-._]/g) ?? []).length <= 2
}
/** What to hide, and whether there is a key at all: one that is too short or too usual to hide is still a key. */
function look(text: string, name = ''): { values: string[]; any: boolean } {
  const values: string[] = [], strict = /^(tokens?|auth)\.json$/i.test(name) // often the texts of a sign-in page, in many languages
  let any = false, inside = false // inside: the lines of a private key
  const add = (value: string): void => { if (!value || (strict && !/^(?=.*\d)\S{16,}$/.test(value))) return; any = true; if (value.length >= 6 && !USUAL.test(value)) values.push(value) }
  const addresses = (line: string): void => {
    for (const [, user, word] of line.matchAll(signIn)) if (password(user!, word!)) add(word!)
    for (const [, word] of line.matchAll(tokenOnly)) if (token(word!)) add(word!)
  }
  const all = text.trim(), code = CODE.test(name)
  if (/^[[{]/.test(all)) {
    try {
      const walk = (value: unknown, key: string, depth: number): void => {
        if (typeof value === 'string') { if (value.includes('\n')) { const inner = look(value); values.push(...inner.values); any ||= inner.any } else if (isKey(key, value)) add(value); addresses(value) }
        else if (value && typeof value === 'object' && depth < 50) for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? key : k, depth + 1)
      }
      walk(JSON.parse(all), '', 0)
      return { values, any }
    } catch { /* cut, or not JSON: line by line */ }
  }
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 20_000) continue
    // A private key, also one that a program has in quotes, or with \n in one long line.
    const begin = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY(-----)?/.exec(line)
    if (begin || inside) {
      const rest = (begin ? line.slice(begin.index + begin[0].length) : line).replace(/\\[nr]/g, ' '), end = rest.indexOf('-----END ')
      const words = (end < 0 ? rest : rest.slice(0, end)).replace(/["'`\\;,()]/g, ' ').split(/\s+/).filter(Boolean)
      // The first line that cannot belong to a key ends it. Then this was only a program that speaks of keys.
      const belongs = words.every((word) => /^[A-Za-z\d+/]+={0,2}$/.test(word)) || /^\s*["']?(Proc-Type|DEK-Info):/.test(rest)
      if (belongs) for (const word of words) if (word.length >= 16) add(word)
      inside = belongs && end < 0
      if (belongs) continue
    }
    if (!code && /^\s*[A-Za-z\d+/=]{40,}\s*$/.test(line)) { add(line.trim()); continue }
    addresses(line)
    if (/^\.?(pgpass|htpasswd)$/i.test(name)) { if (!line.startsWith('#') && line.includes(':')) { const parts = line.trim().split(':'); add(parts.at(-1)!); if (parts.at(-1)) values.push(parts.slice(-2).join(':')) } continue }
    if (/netrc$/i.test(name)) for (const [, word] of line.matchAll(/\bpassw(?:or)?d\s+(\S+)/gi)) add(word!)
    for (const [, key, word] of line.matchAll(/#define\s+(\w{1,80})\s+"([^"]*)"/g)) if (isKey(key!, word!)) add(word!)
    for (const [, key, value] of line.matchAll(/(?<![\w.-])([\w.-]{1,80})["']?(?:\[\d{0,6}\])?\s{0,20}(?::=|[:=])\s{0,20}("[^"]*"|'[^']*'|`[^`]*`|[^\s,;{}"'`][^\s,;}]*)/g)) {
      const quoted = /^["'`]/.test(value!), word = quoted ? value!.slice(1, -1) : value!
      if ((quoted || !code) && isKey(key!, word)) add(word) // in a program, what has no quotes is a name or a call
    }
    if (code) continue
    // Without quotes a password may have spaces in it.
    const pair = /^\s{0,40}(?:export\s{1,9})?([\w.-]{1,80})\s{0,9}[:=]\s{0,9}([^\s"'`#{][^#]*)/.exec(line), value = pair?.[2]!.trim()
    if (pair && /\s/.test(value!) && isKey(pair[1]!, value!)) add(value!)
  }
  return { values, any }
}
export const keysIn = (text: string, name = ''): string[] => look(text, name).values

const surely = (name: string): boolean => secretName(name)
/** null: no key file. Otherwise its keys, and whether one was really seen: an .env with only a port in it is asked about, too. */
function judge(name: string, text: string | null): { values: string[]; any: boolean } | null {
  const known = surely(name)
  if (!known && !SOMETIMES.test(name)) return null
  const found = look(text ?? '', name)
  if (text === null || (known && !/env|npmrc|\.(json|ya?ml|toml|ini|txt|tfvars|vars)$/i.test(name))) found.any = true
  return (known ? holdsNone(name, text) : !found.any) ? null : found
}

// The old versions of files that may hold keys: a command can take them out of the history. Git runs locked in, because a project can name programs for it.
// First only the names, then the contents of those that count: a large file with a similar name must not get in the way.
const LOG = 'GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null git --no-pager -c core.quotePath=off log --all --reflog --no-renames --no-ext-diff --no-textconv --no-color --no-show-signature --diff-filter=AM --pretty=format:'
const OLD = ['*env*', '*secret*', '*credential*', '*.key', '*.pem', 'id_*', '*/id_*', '*.p12', '*.pfx', '*.jks', '*.keystore', '*.ppk', '*.kdbx', '*npmrc', '*netrc', '*pypirc', '*pgpass', '*htpasswd', '*.dev.vars', '*.tfvars', '*tfstate*', '*token*.json', '*auth.json', '*service*account*.json', '*adminsdk*']
const NAMES = '(' + LOG.replace(' git ', ' git --icase-pathspecs ') + ' --name-only -z -- ' + OLD.map((o) => '"' + o + '"').join(' ') + '; echo "/exit $?") | tr "\\0" "\\n" | sort -u | head -c 1000000'
const MOST_HISTORY = 3_000_000
type Old = Map<string, string> | null
const asked = new Map<string, { state: string; old: Old }>()

/** Changes when the history does. '': cannot be said, so look again. */
async function stateOf(repo: string): Promise<string> {
  const parts: string[] = []
  const walk = async (at: string, words: boolean): Promise<void> => {
    for (const entry of await readdir(at, { withFileTypes: true }).catch((): Dirent[] => [])) {
      if (parts.length > 5000) return
      const full = join(at, entry.name)
      if (entry.isDirectory()) await walk(full, words)
      else if (words) parts.push(full, (await beginning(full))?.slice(0, 200) ?? '')
      else { const info = await stat(full).catch(() => null); parts.push(full, String(info?.size), String(info?.mtimeMs)) }
    }
  }
  const git = join(repo, '.git')
  for (const name of ['packed-refs', 'HEAD', 'config']) { const info = await stat(join(git, name)).catch(() => null); parts.push(String(info?.size), String(info?.mtimeMs)) }
  await walk(join(git, 'refs'), true); await walk(join(git, 'logs'), false); await walk(join(git, 'reftable'), false)
  return parts.length > 5000 ? '' : createHash('sha256').update(parts.join('\n')).digest('hex')
}
/** null: it took too long, or there is too much. */
async function inHistory(repo: string, box: Confined): Promise<Old> {
  const state = await stateOf(repo), known = asked.get(repo)
  if (state && known?.state === state) return known.old
  const old = await readHistory(repo, box)
  asked.set(repo, { state, old })
  return old
}
async function readHistory(repo: string, box: Confined): Promise<Old> {
  const run = async (command: string): Promise<string | null> => {
    const { output, ended } = await runCommand(command, { cwd: repo, seconds: 15, signal: new AbortController().signal, limit: 2 * MOST_HISTORY, confined: { ...box, args: [...box.args.slice(0, -1), command] } })
    return ended === 'exit' ? output : null
  }
  const names = await run(NAMES)
  if (names === null || names.length >= 999_000 || !names.split('\n').includes('/exit 0')) return null // a history that cannot be read is not an empty one
  const paths = names.split('\n').filter((path) => path && (secretName(path) || SOMETIMES.test(basename(path))) && !path.split('/').some((part) => SKIP.has(part)))
  if (!paths.length) return new Map()
  if (paths.length > 300) return null
  const output = await run('(' + LOG + ' -p -U0 --src-prefix=a/ --dst-prefix=b/ -- ' + paths.map((path) => "':(literal)" + path.replaceAll("'", "'\\''") + "'").join(' ') + '; code=$?; echo; echo "/exit $code") | head -c ' + MOST_HISTORY)
  if (output === null || !output.trimEnd().endsWith('/exit 0')) return null
  const old = new Map<string, string[]>()
  let lines: string[] | null = null, both = ''
  for (const line of output.split('\n')) {
    const path = /^(?:\+\+\+ b\/(.*?)\t?|Binary files .* and b\/(.*) differ)$/.exec(line), name = path?.[1] ?? path?.[2]
    if (line.startsWith('diff --git ')) { lines = null; both = line.slice(13) } // "name b/name"
    else if (!lines && /^index .*\.\.e69de29/.test(line)) { const empty = both.slice(0, (both.length - 3) / 2); old.set(empty, old.get(empty) ?? []) }
    else if (name && !lines) { lines = old.get(name) ?? []; old.set(name, lines); if (path![2]) lines.push('\0') }
    else if (lines && line.startsWith('+')) lines.push(line.slice(1))
  }
  // A name that came without contents, whatever the reason: then it counts by its name.
  return new Map(paths.map((path) => {
    const text = old.get(path)?.join('\n') ?? (secretName(path) ? 'KEY=unknown' : '')
    return [path, text.includes('\0') && !/\.key$/i.test(path) ? `${text}\nKEY=unknown` : text] // git may also be told to call a text binary
  }))
}

/** locked: also look at what git remembers, locked in like the command itself.
 *  sure: the files in which a key was really seen. */
export async function keyFiles(folder: string, locked: Confined | null = null): Promise<KeyFiles> {
  const files = new Set<string>(), sure = new Set<string>(), values = new Set<string>(), repos: string[] = []
  let seen = 0, folders = 0, unsure = ''
  const nameOf = (full: string): string => full.slice(folder.length + 1).replaceAll('\\', '/')
  const count = (shown: string, found: { values: string[]; any: boolean } | null): void => { if (!found) return; files.add(shown); if (found.any) sure.add(shown); for (const value of found.values) values.add(value) }
  const walk = async (at: string, depth: number): Promise<void> => {
    if (++folders > MOST_FOLDERS || seen > MOST || depth > DEEPEST) { unsure = 'too many files to look for keys in all of them'; return }
    const entries = await readdir(at, { withFileTypes: true }).catch((): Dirent[] => [])
    seen += entries.length
    for (const entry of entries) {
      const full = join(at, entry.name)
      if (entry.name === '.git') {
        if (entry.isDirectory()) repos.push(at)
        const config = (await beginning(join(full, 'config')) ?? '').split('\n').filter((line) => line.length < 3000 && /url|insteadof|extraheader|password/i.test(line)).join('\n')
        const found = look(config)
        if (found.any || /extraheader\s*=\s*\S/i.test(config)) count(nameOf(join(full, 'config')), { any: true, values: [...found.values, ...config.split('\n').filter((line) => /extraheader/i.test(line)).map((line) => line.trim().split(/\s+/).pop()!).filter((word) => word.length >= 12)] })
        continue
      }
      if (entry.isDirectory()) { if (!SKIP.has(entry.name)) await walk(full, depth + 1); continue }
      const names = [entry.name, ...(entry.isSymbolicLink() ? [basename(await realpath(full).catch(() => entry.name))] : [])]
      const name = names.find(surely) ?? names.find((n) => SOMETIMES.test(n))
      if (name) count(nameOf(full), judge(name, await beginning(full)))
    }
  }
  await walk(folder, 0)
  if (locked) {
    if (repos.length > 5) unsure = 'too many git repositories to look for keys in all of them'
    for (const repo of repos.slice(0, 5)) {
      const old = await inHistory(repo, locked)
      if (!old) unsure = 'a history of git that is too long to look for keys in all of it'
      for (const [path, text] of old ?? []) {
        const found = judge(basename(path), text), now = nameOf(join(repo, path))
        if (found && files.has(now)) for (const value of found.values) values.add(value); else count(`${now} (in the history of git)`, found)
      }
    }
  }
  return { files: [...files].sort(), sure: [...sure].sort(), values: [...values], unsure }
}

/** While a command runs that nobody was asked about: says when a file with keys comes into the project. */
export function watchForKeys(folder: string, found: (files: string[]) => void): () => void {
  let timer: NodeJS.Timeout, over = false
  const again = (wait: number): void => { timer = setTimeout(async () => {
    const from = performance.now(), { sure } = await keyFiles(folder).catch(() => ({ sure: [] as string[] }))
    if (over) return
    if (sure.length) found(sure); else again(Math.max(700, 15 * (performance.now() - from))) // never more than a small part of the time
  }, wait) }
  again(500)
  return () => { over = true; clearTimeout(timer) }
}

const BESIDE = String.raw`(?<![\w.-])[\w.-]{0,60}(?:pass|pwd|psk|pin|key|token|secret|credential|auth|cookie)[\w.-]{0,40}["']?(?:\[\d{0,6}\])?(?:[ \t]{0,20}[:=][ \t]{0,20}["'\x60]?|[ \t]{1,20}["'\x60]|(?<=passw(?:or)?d)[ \t]{1,20})`
export function hideKeys(text: string, values: string[]): string {
  let clean = text
  for (const value of [...new Set(values)].sort((a, b) => b.length - a.length)) {
    // A password that is an ordinary word is hidden only beside a name for a password. Elsewhere it is the word.
    clean = /^([a-z]{1,12}|[A-Z][a-z]{1,11}|[A-Z]{1,12})$/.test(value) ? clean.replace(new RegExp(`(${BESIDE})${value}(?![\\w-])`, 'gi'), (_, before: string) => before + HIDDEN_KEY) : clean.replaceAll(value, HIDDEN_KEY)
  }
  return redact(clean, HIDDEN_KEY)
    .replace(signIn, (all, user: string, word: string) => (password(user, word) ? `://${user}:${HIDDEN_KEY}@` : all))
    .replace(tokenOnly, (all, word: string) => (token(word) ? `://${HIDDEN_KEY}@` : all))
}
