import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evaluate, check, compare, validate } from '../src/core.js'
import { live, offline } from '../src/providers.js'

const read = file => JSON.parse(readFileSync('data/' + file + '.json'))
const cases = read('cases'), prompts = read('prompts'), base = await evaluate(cases, offline(read('fixtures')), 'small', 'v1', prompts.v1)
const run = provider => evaluate(cases,provider,'small','v1',prompts.v1)

test('rejects malformed, incomplete or incorrect output before judging', async () => {
  for (const raw of ['null','{','{}','[]','{"category":"billing","urgent":"false","reply":"ok"}']) {
    assert.ok(check(raw,cases[0]))
  }
  const result = await run(offline(read('fixtures')))
  assert.equal(result.passed,3)
  assert.equal(result.calls,10)
  assert.equal(result.rows[3].reason,'wrong category')
  assert.equal(result.rows[5].reason,'wrong urgency')
  assert.equal(result.rows[2].pass,false)
})

test('rejects duplicate IDs, stale fixtures and incompatible comparisons', async () => {
  assert.throws(() => validate([]))
  assert.throws(() => validate([cases[0],cases[0]]))
  await assert.rejects(evaluate(cases,offline(read('fixtures')),'small','v1','changed'), /stale/)
  const f = read('fixtures')
  f['small/v1'].answers.receipt.evidence = 'old'
  await assert.rejects(run(offline(f)),/Stale verdict/)
  for (const field of ['dataset','scorer','mode','judgeId','rubric']) {
    assert.throws(() => compare(base,{...base,[field]:'changed'}),/Incompatible/)
  }
})

const model = {id:'mock',input:1,output:2}
const config = {endpoint:'https://example.invalid',models:{small:model,large:model,judge:model}}
const response = content => ({ok:true,json:async () => ({
  choices:[{message:{content}}],usage:{prompt_tokens:10,completion_tokens:5}
})})

test('live adapter separates tickets from references and bills both calls', async () => {
  let n = 0
  const provider = live(config,'fake',async (_,opts) => {
    const {messages} = JSON.parse(opts.body)
    if (++n === 1) {
      assert.equal(messages[1].content,cases[0].ticket)
      return response(base.rows[0].raw)
    }
    assert.equal(JSON.parse(messages[1].content).reference,cases[0].reference)
    return response('{"pass":true,"reason":"ok"}')
  })
  const result = await evaluate(cases.slice(0,1),provider,'small','v1',prompts.v1)
  assert.equal(result.passed,1)
  assert.equal(result.usd,0.00004)
})

test('provider failures and malformed verdicts abort the run', async () => {
  assert.throws(() => live(config,''),/EVAL_API_KEY/)
  await assert.rejects(run(live(config,'fake',async () => ({status:429}))), /429/)
  await assert.rejects(run(live(config,'fake',async () => response(base.rows[0].raw))), /Invalid judge/)
})

test('CLI detects a new failure even with a higher aggregate score', () => {
  const out = mkdtempSync(join(tmpdir(),'harness-'))
  const cli = (...args) => spawnSync(process.execPath,['src/cli.js','--out',out,...args],{encoding:'utf8'})
  assert.equal(cli('--matrix').status,0)
  const baseline = join(out,'synthetic-small-v1.json')
  assert.equal(cli('--baseline',baseline).status,0)
  const regression = cli('--regression','--baseline',baseline)
  assert.equal(regression.status,1)
  assert.match(regression.stdout,/4\/6/)
  assert.match(regression.stdout,/lockout .*regression/)
  assert.equal(cli('--model','missing').status,2)
  assert.equal(cli('--matrix').status,0)
})
