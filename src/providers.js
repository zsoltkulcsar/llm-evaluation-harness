import { hash, rubric } from './core.js'

export function offline(fixtures) {
  let answer, cost = 0, calls = 0
  return {
    generate(model, prompt, instruction, c) {
      const fixture = fixtures[model + '/' + prompt]
      const entry = fixture?.answers[c.id]
      if (!entry || fixture.instruction !== hash(instruction) || entry.ticket !== hash(c.ticket)) {
        throw Error('Missing or stale fixture: ' + [model,prompt,c.id].join('/'))
      }
      cost += fixture.microUSD
      calls++
      answer = entry
      return entry.raw
    },
    judge(c, reply) {
      if (answer.evidence !== hash([c.reference,reply])) throw Error('Stale verdict: ' + c.id)
      cost += 20
      calls++
      return answer.verdict
    },
    metadata: () => ({ mode:'synthetic', judgeId:'fixture-v1', calls, usd:cost / 1e6 })
  }
}

export function live(config, key, request = fetch) {
  if (!key || new URL(config.endpoint).protocol !== 'https:') throw Error('Set EVAL_API_KEY and an HTTPS endpoint')
  for (const role of ['small','large','judge']) {
    const m = config.models[role]
    if (!m?.id || m.id.startsWith('REPLACE') ||
        ![m.input,m.output].every(n => Number.isFinite(n) && n >= 0)) throw Error('Configure model and rates for ' + role)
  }
  const usage = []
  async function complete(role, system, user) {
    const m = config.models[role]
    const res = await request(config.endpoint, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(60000),
      headers:{ Authorization:'Bearer ' + key, 'Content-Type':'application/json' },
      body:JSON.stringify({ model:m.id, temperature:0, messages:[
        {role:'system',content:system}, {role:'user',content:user}
      ] })
    })
    if (!res.ok) throw Error(role + ' HTTP ' + res.status)
    const body = await res.json()
    const content = body.choices?.[0]?.message?.content
    const input = body.usage?.prompt_tokens, output = body.usage?.completion_tokens
    if (typeof content !== 'string' || ![input,output].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw Error('Missing content or usage for ' + role)
    }
    usage.push({ role, model:m.id, input, output, usd:(input*m.input + output*m.output)/1e6 })
    return content
  }
  return {
    generate: (model, prompt, instruction, c) => complete(model, instruction, c.ticket),
    judge: async (c, reply) => JSON.parse(await complete('judge', rubric,
      JSON.stringify({ticket:c.ticket,reference:c.reference,reply}))),
    metadata: () => ({ mode:'live', judgeId:config.models.judge.id, calls:usage.length,
      usd:usage.reduce((sum,u) => sum + u.usd, 0), usage })
  }
}
