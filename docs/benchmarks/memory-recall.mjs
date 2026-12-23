// Baseline for v1.0.2. Run with node docs/benchmarks/memory-recall.mjs
// No real profile or chat is used. Update prompt assertions if the protocol changes.
// This measures the journal text present in the hook output, not the assistant's answer.
// Each row contains one tag, its journal text, a direct cue, a paraphrase and an unrelated use of the tag.
// Add --no-tags to remove all tags. Add --pin to pin only the target entry in each case.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { strict as assert } from 'node:assert'

const examples = [
  ['纸船','我和搭档说好，提到“纸船”就只留一句明天的起点，不再催进度。','纸船是什么意思？','不再催进度的暗号是什么？','给纸船图标换个颜色。'],
  ['海盐','我记得对方最爱海盐焦糖冰淇淋，觉得甜里带咸才好吃。','还记得海盐口味吗？','上次最喜欢的冰淇淋是哪种？','海盐是怎么晒出来的？'],
  ['日落','我答应等到日落，陪对方去桥边拍一张剪影。','日落时约好做什么？','太阳下山后我们准备去哪儿？','给设置按钮加一个日落色渐变。'],
  ['白噪音','我记下了一个习惯，写文档时喜欢听雨声当白噪音。','我喜欢哪种白噪音？','写文档时适合放什么声音？','解释白噪音的功率谱密度。'],
  ['周报','我答应在周报开头只列三项最重要的进展，再写风险。','周报怎么写来着？','每周总结的开场要放几个重点？','把文件名周报改成简报。'],
  ['键盘','我和对方选了这把静音键盘，免得晚上吵醒室友。','当初为什么选这把键盘？','我们为什么没有买那把机械的？','帮我补上网页的键盘导航。'],
  ['回滚','我记下这次回滚的原因，旧版客户端无法打开新格式的文件。','我们上次为什么回滚？','之前退回老版本是因为旧版客户端出问题了吗？','把“回滚”翻译成德语。'],
  ['接力','我们给结对编程取名接力，每十五分钟交换一次主导权。','接力的规则是什么？','两人一起写代码时多久换一次手？','田径比赛的接力区有多长？'],
  ['anchor','We chose anchor as the cue to slow down and check one detail at a time.','What was our anchor cue?','What was our signal to pause and focus on a single thing?','Style the anchor element inside the footer.'],
  ['mint','I learned they prefer mint tea with no sugar after dinner.','How do I take my mint tea?','What kind of tea do I prefer after dinner?','Use mint green for the status icon.'],
  ['しおり','しおりを合図にして、次の一行だけを書いて作業を終えた。','しおりの合図を覚えてる？','終わる前に何を書くんだっけ？','ブラウザのしおりを削除する方法を説明して。'],
  ['コーヒー','一緒にコーヒーを選んだ。いつもミルクだけを入れる。','コーヒーには何を入れる？','いつものカフェラテに砂糖を入れてたっけ？','コーヒー豆の産地を一覧にして。']
]

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'))
try {
  for (const k of ['DATA','DB','BRAIN']) {
    const dir = path.join(tmp, k.toLowerCase())
    fs.mkdirSync(dir)
    process.env['AGY_SOUL_' + k + '_DIR'] = dir
  }
  const load = file => import(new URL('../../' + file, import.meta.url))
  const { ensureDataStore, saveCard, setBindingScope, readRuntime } = await load('core/store.mjs')
  const { addJournalEntry, buildMemorySnapshot, updateJournalEntry } = await load('core/memory.mjs')
  const { runPreInvocation } = await load('hooks/inject.mjs')
  const { runStopHook } = await load('hooks/reflect-signal.mjs')
  const opts = { dataDir:process.env.AGY_SOUL_DATA_DIR, appDataDir:tmp, hostVersion:'2.42.0' }
  const pair = { characterId:'guide',userId:'reader' }
  ensureDataStore(opts)
  for (const [kind,id] of [['character','guide'],['user','reader']]) {
    saveCard(kind,{id,meta:{name:id},body:'Test card.'},opts)
  }
  setBindingScope({scope:'global',patch:pair},opts)
  const add = (content, tags, date) => addJournalEntry('guide','reader',{content,tags,date},opts)
  const withTags = !process.argv.includes('--no-tags')
  const pin = process.argv.includes('--pin')
  const entryIds = []
  console.log({withTags,pin})
  for (const [i,[tag,entry]] of examples.entries()) {
    const saved = add(entry,withTags ? [tag] : [],'2026-10-'+String(1+i).padStart(2,'0'))
    entryIds.push(saved.entry.id)
  }
  for (const [i,s] of ['设置页','导出按钮','主题配色','发布说明','导航栏'].entries()) add('我整理了'+s+'。',[],'2026-11-0'+(1+i))
  const snap = buildMemorySnapshot({resolved:{active:true,...pair},opts})
  assert.equal(snap.includedIds.length,5)
  assert(!examples.some(([,entry])=>snap.memoryBlock.includes(entry)))
  const ask = (conversationId,lastUserInput,initialNumSteps) => {
    const out = runPreInvocation({conversationId,lastUserInput,initialNumSteps,invocationNum:0,isSubagent:false},opts)
    runStopHook({conversationId,terminationReason:'NO_TOOL_CALL',continuationActive:false},opts)
    assert(readRuntime(conversationId,opts).active)
    const prompt = out.injectSteps?.[0].systemMessage.systemMessage ?? ''
    const hits = examples.filter(([,text]) => prompt.includes(text)).map(([tag]) => tag)
    return {prompt,hits}
  }
  const rows = []
  for (const [i,[target,entry,direct,paraphrase,unrelated]] of examples.entries()) {
    if(pin) updateJournalEntry('guide','reader',entryIds[i],{pinned:true},opts)
    for (const [type,query] of Object.entries({direct,paraphrase,unrelated})) {
      const conv = type+'-'+i
      const fresh = ask('fresh-'+conv,query,1)
      assert(fresh.prompt.includes('<soul_memory>'))
      const repeat = ask('fresh-'+conv,query,4)
      const warm = ask(conv,'Hi',1)
      const steady = ask(conv,query,4)
      ask('compact-'+conv,'Hi',10)
      const compact = ask('compact-'+conv,query,3)
      assert(compact.prompt.includes('reason="compact"'))
      rows.push({type,target,query,fresh:fresh.hits,repeat:repeat.hits,warm:warm.hits,steady:steady.hits,compact:compact.hits})
    }
    if(pin) updateJournalEntry('guide','reader',entryIds[i],{pinned:false},opts)
  }
  const columns = ['fresh','repeat','warm','steady','compact']
  console.table(rows.map(r=>({type:r.type,target:r.target,query:r.query,...Object.fromEntries(columns.map(c=>[c,r[c].join(' / ')]))})))
  for(const type of ['direct','paraphrase','unrelated']) {
    const sample = rows.filter(row=>row.type===type)
    const perTurn = Object.fromEntries(columns.map(c=>[c,sample.filter(row=>row[c].includes(row.target)).length]))
    console.log({type,n:sample.length,...perTurn,otherHits:sample.filter(row=>row.steady.some(t=>t!==row.target)).length})
  }
} finally {
  fs.rmSync(tmp,{recursive:true,force:true})
}
