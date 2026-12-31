// The graph in the real app with a made-up but realistic project. Build the app first. Writes pictures to a new folder.
//   node tests/graph-app.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'
import { realBooks } from './library-judged.mjs'

const STEPS = [
  ['How feedback removes an error', ['feedback', 'closed loop', 'disturbance', 'sensor', 'actuator']],
  ['Describing a motor with states', ['state', 'state-space model', 'linearization', 'equilibrium point', 'input']],
  ['When a system calms down', ['stability', 'eigenvalue', 'matrix exponential', 'Lyapunov function']],
  ['Choosing where the poles go', ['state feedback', 'pole placement', 'controllability', 'damping ratio', 'settling time']],
  ['Knowing what you cannot measure', ['observer', 'observability', 'Kalman filter', 'separation principle']],
  ['Spending energy wisely', ['linear quadratic regulator', 'cost function', 'Riccati equation']],
  ['Removing the last bit of error', ['integral action', 'integrator windup', 'reference tracking', 'anti-windup']],
]
const EXPLAINED = new Set(['feedback', 'closed loop', 'sensor', 'state', 'linearization', 'stability', 'eigenvalue', 'disturbance'])
const READ = new Set(['actuator', 'input', 'state-space model', 'matrix exponential', 'equilibrium point', 'state feedback'])
const NOTES = {
  'Why my motor shakes': 'The closed loop has two eigenvalues close to the axis. See [[Eigenvalues by hand]]. More damping ratio, less shaking.',
  'Eigenvalues by hand': 'For a 2x2 matrix: trace and determinant. Stability needs both real parts negative. [[When a system calms down]]',
  'Feedback in my own words': 'Feedback compares what the sensor says with what I want, so a disturbance is noticed.',
  'Linearization of the pendulum': 'Linearization at the equilibrium point on top. sin x is x.',
  'Questions for Friday': 'Is an observer also possible when observability fails? What does the Riccati equation cost?',
  'Motor data': 'The model is in [motor.py](../project/motor.py). Input is the voltage.',
  'Shopping list': 'Cable, screws.',
}
export async function project(run, folder) {
  mkdirSync(join(folder, '.naqsh'), { recursive: true }); mkdirSync(join(folder, 'notes')); mkdirSync(join(folder, 'project'))
  for (const [name, text] of Object.entries(NOTES)) writeFileSync(join(folder, 'notes', `${name}.md`), `# ${name}\n\n${text}\n`)
  writeFileSync(join(folder, 'project', 'motor.py'), 'J = 0.01\n')
  const ask = (name, input) => run.page.evaluate(([n, i]) => window.naqsh.ask(n, i), [name, input])
  writeFileSync(join(run.profile, 'recent.json'), JSON.stringify([folder]))
  await ask('workspace:open', { folder })
  await ask('books:add', { link: true, files: realBooks().filter((f) => /Feedback Systems|Hespanha|Rugh|State Observer|Stabilizability\.pdf|LQR_/.test(f)) })
  for (let n = 0; (await ask('books:list')).some((b) => b.status === 'waiting' || b.status === 'reading'); n++) { assert.ok(n < 900); await new Promise((r) => setTimeout(r, 100)) }
  const steps = []
  for (const [i, [title, terms]] of STEPS.entries()) {
    const [hit] = await ask('books:search', { query: terms[0], limit: 1 })
    steps.push({ id: String(i + 1), title, why: 'So that you can decide it for your own motor.', terms, minutes: 25, place: { bookId: hit.bookId, page: hit.page, quote: hit.quote }, done: i < 2 })
  }
  writeFileSync(join(folder, '.naqsh', 'path.json'), JSON.stringify({ goal: 'Make my motor stop shaking', field: 'Control engineering', summary: 'You will build a controller.', steps, firstBuild: 'A simulation of the motor.' }))
  for (const term of STEPS.flatMap((s) => s[1])) await ask('terms:save', { term, meaning: `What ${term} means, in one plain sentence from the book.`, state: EXPLAINED.has(term) ? 'explained' : READ.has(term) ? 'read' : 'new', ...(EXPLAINED.has(term) ? { yourWords: `I would say ${term} is what keeps the motor honest.` } : {}) })
  return ask
}
/** Opens the project like a user, and shows the graph. */
export async function showGraph(run, folder) {
  await run.page.reload()
  await toMain(run.page, folder.split('/').at(-1))
  await run.page.getByRole('button', { name: 'Graph' }).first().click()
  await run.page.waitForSelector('.graph-stage canvas')
}

if (process.argv[1] === import.meta.filename) {
  const out = mkdtempSync(join(tmpdir(), 'naqsh-graph-'))
  const folder = join(out, 'Calm motor'); mkdirSync(folder)
  const run = await launch()
  const { page } = run
  const ask = await project(run, folder)
  const graph = await ask('graph:get')
  console.log(graph.nodes.length, 'nodes', graph.edges.length, 'edges')
  await showGraph(run, folder)
  const shot = async (name) => { await page.screenshot({ path: join(out, `${name}.png`) }); console.log(join(out, `${name}.png`)) }
  const theme = (name) => page.evaluate((t) => { document.documentElement.dataset.theme = t }, name)
  await page.waitForTimeout(3500)
  await shot('dark'); await theme('light'); await page.waitForTimeout(200); await shot('light'); await theme('dark')

  // Keys: walk, read what is said, open.
  await page.locator('.graph-stage canvas').focus()
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft']) await page.keyboard.press(key)
  await page.waitForTimeout(500)
  assert.match(await page.locator('.graph-stage .sr').textContent(), /, (?:your|step|explained|read|new|file)/)
  await shot('keys')
  await page.keyboard.press('Escape')
  await page.getByLabel('Find in the graph').fill('observ'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  await shot('search')
  await page.getByLabel('Find in the graph').fill('')

  // Positions stay, and a new note appears by itself.
  const spots = () => page.evaluate((f) => JSON.parse(localStorage.getItem(`graph:${f}`)).spots, folder)
  await page.waitForTimeout(3000)
  const before = await spots()
  writeFileSync(join(folder, 'notes', 'New thought.md'), '# New thought\nThe Kalman filter is an observer.')
  for (let n = 0; n < 40 && !(await spots())['note:notes/New thought.md']; n++) await page.waitForTimeout(500) // it is saved when the picture has come to rest
  const after = await spots()
  assert.ok(after['note:notes/New thought.md'], 'a new note did not appear')
  const moved = Object.keys(before).map((id) => Math.hypot(before[id][0] - after[id][0], before[id][1] - after[id][1])).sort((a, b) => b - a)
  console.log('a new note moved the others by at most', Math.round(moved[0]), 'and usually', Math.round(moved[Math.floor(moved.length / 2)]))
  await page.getByLabel('Show as a list').click(); await page.waitForTimeout(200); await shot('list')
  await page.getByRole('button', { name: 'Feedback in my own words' }).last().click()
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.tab.on').first().textContent(), 'Feedback in my own words')
  assert.deepEqual(run.errors, [])
  await run.app.close()
  console.log('ok')
}
