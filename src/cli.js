import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { evaluate, compare } from './core.js'
import { offline, live } from './providers.js'

const read = path => JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/, ''))
const score = run => run.passed + '/' + run.rows.length
const label = run => run.model + '/' + run.prompt
const mark = pass => pass ? 'pass' : 'fail'
const table = runs => [
  '| Model / prompt | Passed | Calls | Estimated USD |',
  '|---|---:|---:|---:|',
  ...runs.map(r => '| ' + [label(r),score(r),r.calls,r.usd.toFixed(7)].join(' | ') + ' |')
]

async function main() {
  const { values:a } = parseArgs({options:{
    model:{type:'string',default:'small'}, prompt:{type:'string',default:'v2'},
    matrix:{type:'boolean'}, live:{type:'boolean'}, baseline:{type:'string'},
    regression:{type:'boolean'}, out:{type:'string',default:'runs'}
  }})
  if (a.matrix && (a.baseline || a.regression) || a.live && !a.matrix && !a.baseline ||
      a.live && a.regression) throw Error('Incompatible options or missing live baseline. See README.')
  const cases = read('data/cases.json'), prompts = read('data/prompts.json')
  const config = a.live ? read('live.json') : null
  const fixtures = a.live ? null : read('data/fixtures.json')
  const models = ['small','large']
  if (!models.includes(a.model) || !Object.hasOwn(prompts,a.prompt)) throw Error('Unknown model or prompt')
  if (a.regression) fixtures[a.model+'/'+a.prompt].answers.lockout.raw = '{}'
  const baseline = a.matrix ? null : read(a.baseline ?? 'data/baseline.json')
  const runs = []
  for (const model of a.matrix ? models : [a.model]) {
    for (const prompt of a.matrix ? Object.keys(prompts) : [a.prompt]) {
      const provider = a.live ? live(config,process.env.EVAL_API_KEY) : offline(fixtures)
      runs.push(await evaluate(cases,provider,model,prompt,prompts[prompt]))
    }
  }
  const lines = ['## Evaluation (' + runs[0].mode + ')', '', 'Scorer ' + runs[0].scorer, '',
    ...table(baseline ? [baseline,...runs] : runs)]
  if (baseline) {
    const diff = compare(baseline,runs[0])
    const count = diff.filter(row => row.change === 'regression').length
    lines.push('', 'Baseline first, candidate second. New failures = ' + count, '',
      '| Case | Baseline | Candidate | Change | Check |','|---|---|---|---|---|',
      ...diff.map(r => '| ' + [r.id,mark(r.before),mark(r.pass),r.change,r.judged?'rubric':r.reason].join(' | ') + ' |'))
    if (count) process.exitCode = 1
  }
  mkdirSync(a.out,{recursive:true})
  for (const run of runs) {
    writeFileSync(a.out + '/' + run.mode + '-' + run.model + '-' + run.prompt + '.json',JSON.stringify(run,null,2)+'\n')
  }
  const summary = lines.join('\n')+'\n'
  writeFileSync(a.out + '/summary.md',summary)
  console.log(summary)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 2
})
