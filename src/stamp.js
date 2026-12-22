import { readFileSync, writeFileSync } from 'node:fs'
import { check, hash, validate } from './core.js'

const read = name => JSON.parse(readFileSync('data/' + name + '.json'))
const cases = read('cases'), fixtures = read('fixtures'), prompts = read('prompts')
validate(cases)
const key = process.argv[2]
const fixture = fixtures[key]
if (!Object.hasOwn(fixtures,key) || !fixture.answers) throw Error('Specify a fixture key such as small/v2')
const prompt = prompts[key.split('/')[1]]
if (!prompt) throw Error('Missing prompt')
fixture.instruction = hash(prompt)
for (const c of cases) {
  const entry = fixture.answers[c.id]
  if (typeof entry?.raw !== 'string') throw Error('Missing answer for ' + c.id)
  entry.ticket = hash(c.ticket)
  if (check(entry.raw,c)) {
    delete entry.evidence
  } else {
    if (typeof entry.verdict?.pass !== 'boolean' || !entry.verdict.reason?.trim()) {
      throw Error('Review verdict for ' + c.id)
    }
    entry.evidence = hash([c.reference,JSON.parse(entry.raw).reply])
  }
}
writeFileSync('data/fixtures.json', JSON.stringify(fixtures,null,2)+'\n')
