import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from './playwright-runtime.mjs'
import { launch, proof, results, scenario } from './harness.mjs'
import { pocketTests } from './pocket-browser.mjs'
import { replay } from '../tools/replay.mjs'
import { render, wav } from '../src/composer/music.ts'
import { starter } from '../src/composer/targets.ts'
import { projectFile, readProject } from '../src/composer/project.ts'
import { readText } from '../src/composer/text.ts'
import { readSketch, shapeOf } from '../src/composer/distribution.ts'
import { blank } from '../src/composer/score.ts'
import { mockWorkbook, archivedSpec } from './workbook.mjs'
import { broker } from '../server/cloud.mjs'
import { compiler } from '../server/compiler.mjs'

const browser = await launch()
async function run(id, flow, settings = {}) {
  if (process.argv[2] && !id.includes(process.argv[2])) return
  const opts = { config: null, guideConfig: null, cloud: broker(null), compilerPool: compiler(null) }
  await scenario(browser, id, { entry: '/#play', opts, ...settings }, async (lab) => {
    const { page } = lab
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
    const click = async (name) => button(name).click()
    const download = async (label, suffix) => {
      const [d] = await Promise.all([page.waitForEvent('download'), click(label)])
      assert.ok(d.suggestedFilename().endsWith(suffix))
      return readFileSync(await d.path())
    }
    const check = async (label) => {
      const report = JSON.parse((await download(label, '.json')).toString('utf8'))
      assert.ok(replay(report).length)
      return report
    }
    await flow({ ...lab, button, click, download, check })
  })
}
try {
  await run('listen-save', async ({ page, click, button, view, download, check, reload }) => {
    await view('studio-open')
    await click(/104 BPM/)
    await view('studio-audio')
    const track = await download(/导出 WAV/, '.wav')
    assert.ok(track.equals(Buffer.from(wav(render(starter(), 104, 'blend')))))
    await click('播放谱面')
    await expect(page.locator('.deck-message')).toContainText(/第 [2-8] 拍/)
    await click('暂停回放')
    const held = await page.locator('.deck-message').innerText()
    await page.waitForTimeout(700)
    assert.equal(await page.locator('.deck-message').innerText(), held)
    await click('只听门序')
    await page.getByRole('slider', { name: '每分钟拍数' }).press('End')
    await click('保存')
    await expect(page.getByRole('dialog')).toBeVisible()
    const before = await check('导出匿名谱面 JSON')
    const { score, settings } = readProject(before)
    assert.equal(settings.bpm, 180)
    assert.equal(settings.mix, 'keys')
    assert.deepEqual(score, starter())
    const incoming = projectFile(blank(3), { bpm: 76, mix: 'wave', objective: shapeOf(score) })
    await page.locator('dialog input[type=file]').setInputFiles({
      name: 'music.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(incoming)),
    })
    await expect(button(/76 BPM/)).toBeVisible()
    await expect(button('改目标')).toBeVisible()
    await click('撤销编排')
    await expect(button(/180 BPM/)).toBeVisible()
    await expect(button('画目标')).toBeVisible()
    await click('重做编排')
    await reload()
    await expect(button(/76 BPM/)).toBeVisible()
    await click('保存')
    const after = await check('导出匿名谱面 JSON')
    assert.deepEqual(after, incoming)
    await click('存入作品架')
    await expect(page.locator('.version-shelf')).toContainText('76 BPM')
    const card = page.locator('.version-shelf .version-open').first()
    await expect(card).toBeFocused()
    await page.locator('.version-remove').click()
    await expect(button('取消')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.version-remove')).toBeFocused()
    await page.keyboard.press('Enter')
    await click('确认删除')
    await expect(button('保存当前谱面')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('textbox', { name: '作品名称' })).toBeFocused()
  })
  await run('draw-and-restore', async ({ page, click, button, view, check, reload }) => {
    await click('画目标')
    await click('三重奏')
    await view('studio-paint')
    await click('精确输入')
    const text = page.getByLabel('目标文本')
    await text.fill('001 7 90°;110 3 0')
    await click('更新画板')
    const pad = await page.locator('.goal-bars').boundingBox()
    await page.mouse.move(pad.x + pad.width * 0.03, pad.y + pad.height * 0.93)
    await page.mouse.down()
    await page.mouse.move(pad.x + pad.width * 0.97, pad.y + pad.height * 0.18, { steps: 11 })
    await page.mouse.up()
    await click('撤销')
    await click('生成谱面并试跑')
    await expect(page.locator('.pinned-goal')).toBeVisible()
    await reload()
    await expect(page.locator('.pinned-goal')).toBeVisible()
    await expect(button('改目标')).toBeVisible()
    await view('studio-two-peaks')
    await click('保存')
    const restored = readProject(await check('导出匿名谱面 JSON'))
    const goal = restored.settings.objective
    assert.equal(goal.n, 3)
    assert.equal(goal.weights[1] / goal.weights[6], 7 / 3)
    assert.equal(goal.phases[1] - goal.phases[6], 90)
  })
  await run(
    'choose-and-count',
    async ({ page, click, view, check, reload }) => {
      await click('选基对照')
      const display = page.locator('.basis-rate strong')
      await expect(display).toHaveText('50.00%')
      await click(/自动选基/)
      await expect(display).toHaveText('100.00%')
      await click('抽一次')
      await click('猜 A')
      await click('本地跑一组对照')
      await expect(page.locator('.basis-batch [role=status]')).toContainText('1024 / 1024')
      await view('studio-classify')
      const full = await check('导出 JSON')
      assert.equal(full.trial.correct, 1024)
      await click('存入实验簿')
      const pair = page.locator('.sheet-detail .sheet-header')
      await expect(pair).toHaveCount(2)
      await reload()
      await expect(pair).toHaveCount(2)
      await view('studio-classification-record')
      await click('结束对照')
      await reload()
      await expect(pair).toHaveCount(1)
    },
    { width: 390, height: 844 },
  )
  await run(
    'guided-pairs',
    async ({ page, click, view, check, reload }) => {
      await page.goto(new URL('#book/samples', page.url()).href)
      const list = page.locator('.replay-examples button')
      const panel = page.locator('.sample-question')
      await expect(list).toHaveCount(10)
      const routes = new Set()
      for (let i = 0; i < 10; i++) {
        const next = list.nth(i)
        await next.click()
        await expect(next).toHaveAttribute('aria-pressed', 'true')
        await expect(panel.locator('p')).toBeHidden()
        await panel.locator('summary').click()
        await expect(panel.locator('p')).toBeVisible()
        const pair = new URL(page.url()).hash
        assert.match(pair, /^#book\/samples\/[a-z0-9]+~[a-z0-9]+$/)
        routes.add(pair)
      }
      assert.equal(routes.size, 10)
      await click('助教改出的 75%')
      await page.waitForURL(/#book\/samples\/my0rk7ah~my0rlibu$/)
      await reload()
      await panel.locator('summary').click()
      await expect(panel).toContainText('358 / 512')
      await expect(page.locator('.sheet-choice[aria-pressed="true"]')).toBeInViewport({ ratio: 0.95 })
      await expect(page.locator('.sheet-detail')).toContainText('原生门序相同，物理位不同')
      await view('assistant-hardware')
      await click('导出实验')
      const a = await check(/^A.*可复算 JSON$/)
      const b = await check(/^B.*可复算 JSON$/)
      assert.deepEqual(a.entry.score, b.entry.score)
      assert.deepEqual(a.entry.program, b.entry.program)
      assert.deepEqual(a.logical, [130, 382])
      assert.deepEqual(b.logical, [154, 358])
      assert.equal(b.entry.backend, 'tianyan176')
      assert.ok(Math.abs(shapeOf(b.entry.score).weights[1] - 75) < 1e-8)
      await click('关闭')
      await page.getByLabel('选择第二条记录').selectOption('')
      await expect(panel).toHaveCount(0)
      await click('真机上的调优')
      await panel.locator('summary').click()
      await view('guided-pair-small')
    },
    { width: 390, height: 844 },
  )
  await run('phase-examples', async ({ page, click, view, check, reload }) => {
    await page.goto(new URL('#book/samples', page.url()).href)
    await click('同概率，不同相位')
    await page.waitForURL(/#book\/samples\/[a-z0-9]+~[a-z0-9]+$/)
    await reload()
    await view('studio-cloud-pair')
    await click(/选基对照 ·/)
    const display = page.locator('.basis-rate strong')
    await expect(display).toHaveText('50.00%')
    await click(/自动选基/)
    await expect(display).toHaveText('95.83%')
    const proof = await check('导出 JSON')
    assert.equal(proof.selected, 'YXX')
    assert.equal(proof.trial, null)
    assert.ok(Math.abs(proof.idealSuccess - (1 + Math.sqrt(0.84)) / 2) < 1e-9)
    await view('studio-readout-yxx')
  })
  await run(
    'six-wire',
    async ({ page, click, view, check, download, button }) => {
      await page.locator('.roll-code').click()
      const editor = page.getByLabel('编排代码')
      await editor.fill('WIRES 6; X Q0; H Q4; CX Q4 Q1; SWAP Q0 Q5')
      await click('应用到谱面')
      await click('编译检查')
      await page.locator('.compiled-tape').waitFor()
      await click('176 真机')
      await click('位序还原')
      await view('studio-six-wire')
      await click('逐门拆解')
      await page.locator('.trace-steps button').filter({ hasText: 'CX' }).click()
      await expect(page.locator('.swap-cost')).toHaveCount(18)
      await view('studio-six-cost')
      await click(/展开 QCIS/)
      const draft = await check('含映射 JSON')
      assert.equal(draft.path.length, 6)
      assert.equal(draft.chosen.engine, 'direct')
      const qasm = await download('逻辑 QASM', '.qasm')
      assert.match(qasm.toString(), /OPENQASM 2\.0/)
      await expect(page.getByRole('dialog')).toContainText('未接入天衍')
      await click('关闭')
      await page.locator('.roll-code').click()
      await click('OpenQASM 2')
      await editor.fill(qasm.toString())
      await expect(button('应用到谱面')).toBeEnabled()
      await click('应用到谱面')
      await click('保存')
      const saved = readProject(await check('导出匿名谱面 JSON'))
      assert.deepEqual(saved.score, draft.score)
    },
    { width: 1280, height: 800 },
  )
  await run(
    'continue-and-tune',
    async ({ page, click, check, view }) => {
      const start = async (text, aim) => {
        const payload = projectFile(readText(text), { bpm: 88, mix: 'blend', objective: readSketch(aim) })
        await click('保存')
        await page.locator('dialog input[type=file]').setInputFiles({
          name: 'composition.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(payload)),
        })
        await click('接着搭')
        await page.locator('.move-work').waitFor()
      }
      await start('WIRES 3;@2 H Q1', '000 1;111 1')
      const original = await check('导出试算 JSON')
      assert.equal(original.result.match, true)
      await view('studio-continue')
      await click('只放第一步')
      await click('接着搭')
      const midway = await check('导出试算 JSON')
      assert.equal(midway.initial.notes.length, 2)
      assert.deepEqual(midway.initial.notes[0], original.initial.notes[0])
      await click('采用并试跑')
      await expect(page.locator('.pinned-goal')).toContainText('理想态达标')
      await start('WIRES 3;@1 RY Q0 477.123456789;@2 RZ Q0 90;@3 CX Q0 Q1;@5 CX Q1 Q2', '000 7;111 3 90')
      await click('只改一处')
      const edit = await check('导出试算 JSON')
      assert.equal(edit.result.match, true)
      await click('精调角度')
      await view('studio-retune')
      await click(/原角度/)
      await expect(page.getByRole('button', { name: '与原稿相同' })).toBeDisabled()
      const reset = await check('导出试算 JSON')
      assert.deepEqual(reset.initial, reset.next)
      const slider = page.getByRole('slider', { name: '试探角度' })
      await slider.press('Home')
      const trial = await check('导出试算 JSON')
      assert.equal(trial.result.match, false)
      await click(/用峰值/)
      await click('采用并试跑')
      await expect(page.locator('.pinned-goal')).toContainText('理想态达标')
      await click('撤销编排')
      await expect(page.locator('.pinned-goal')).not.toContainText('理想态达标')
    },
    { width: 360, height: 800 },
  )
  await run(
    'recovery-offline',
    async ({ page, click, button, view, check, reload }) => {
      const draft = archivedSpec()
      const load = async () => {
        await click('天衍补录')
        await page.getByLabel('补录线路 JSON').setInputFiles({
          name: 'receipt.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(draft)),
        })
        await expect(button('读取原始 XLSX')).toBeEnabled()
      }
      await load()
      const file = page.getByLabel('天衍原始 XLSX'),
        save = button('作为导入记录保存')
      assert.deepEqual(await check('导出底稿'), draft)
      for (const [params, reason] of [
        [{ header: 'Q19' }, '物理位不相符'],
        [{ rows: 128 }, '底稿要求 64 次'],
        [{ sheet: 'graphResult' }, '第一张表'],
        [{ formula: true }, '公式'],
      ]) {
        await file.setInputFiles(await mockWorkbook(params))
        await expect(page.locator('.recover [role=alert]')).toContainText(reason)
        await expect(save).toBeDisabled()
      }
      await file.setInputFiles(await mockWorkbook())
      const grid = page.locator('.recovery-scroll tr')
      await expect(grid).toHaveCount(3)
      assert.deepEqual(await grid.nth(1).locator('td').allTextContents(), ['01', '01', '48'])
      assert.deepEqual(await grid.nth(2).locator('td').allTextContents(), ['10', '10', '16'])
      await view('studio-recovery')
      await expect(save).toBeDisabled()
      await page.getByLabel(/我已核对平台任务/).check()
      await save.click()
      await expect(page.locator('.sheet-choice')).toContainText('导入声明')
      await reload()
      await load()
      await file.setInputFiles(await mockWorkbook())
      await page.getByLabel(/我已核对平台任务/).check()
      await expect(save).toBeDisabled()
      await view('studio-duplicate')
      await click(/查看已有记录/)
      await expect(page.locator('.sheet-choice')).toHaveCount(1)
      await expect(page.locator('.sheet-choice')).toContainText('导入声明')
    },
    { entry: '/#book', width: 390, height: 844 },
  )
  await run(
    'decision-lab',
    async ({ page, view, button, click, reload, check }) => {
      await click('选基对照')
      await page.getByRole('link', { name: /三轨相位判别/ }).click()
      const stat = page.locator('.decision-number')
      await expect(stat).toContainText('1074 / 2048')
      await view('studio-phase-study')
      await click('全振幅')
      await expect(stat).toContainText('1961 / 2048')
      await click('真机复测')
      await expect(stat).toContainText('566 / 1024')
      await click(/读到 010 判为 B/)
      const report = await check('导出判别 JSON')
      assert.equal(report.original, false)
      assert.equal(report.estimates[3].reference, null)
      assert.equal(report.rule, 'ABAABAAB')
      await click('ZZZ')
      await expect(stat).toContainText('512 / 1024')
      await click('YXX')
      await expect(button(/读到 010 判为 A/)).toBeVisible()
      await click('恢复预设')
      await expect(stat).toContainText('566 / 1024')
      await click('ZZZ')
      await reload()
      await expect(stat).toContainText('512 / 1024')
      await click('真机首轮')
      await expect(stat).toContainText('1024 / 2048')
      await click('试验全部 27 组读出')
      await expect(page.locator('.basis-rate strong')).toHaveText('50.00%')
      await click(/自动选基/)
      await expect(page.locator('.basis-rate strong')).toHaveText('95.83%')
      await click('关闭')
      await page.locator('summary').filter({ hasText: '查看两条没有返回计数的路径' }).click()
      await click('联动 110')
      await expect(page.getByRole('dialog')).toContainText('运行失败')
      await expect(button('下载记录 JSON')).toHaveCount(0)
      await click('关闭')
      await click(/001 直接制备/)
      const control = await check('下载记录 JSON')
      assert.equal(control.logical[1], 112)
      await view('studio-control')
      await click('关闭')
      await click('YXX')
      await click('看 B 的线路')
      const b = await check('下载记录 JSON')
      assert.equal(b.entry.shots, 1024)
      await click('载入编排台')
      await expect(page.locator('.pinned-goal')).toContainText('理想态达标')
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, b.entry.score)
    },
    { width: 320, height: 740 },
  )
  await run(
    'mission-restore',
    async ({ page, button, click, view, check, reload }) => {
      const load = async (doc) => {
        await click('保存')
        await page.locator('dialog input[type=file]').setInputFiles({
          name: 'play.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(doc)),
        })
      }
      const spec = projectFile(starter(), { bpm: 88, mix: 'wave', objective: shapeOf(starter()) })
      await load(spec)
      await expect(button(/88 BPM/)).toBeVisible()
      await click('闯关')
      await expect(page.locator('.level-lead')).toBeVisible()
      await view('studio-puzzles')
      await click('进入第 1 关')
      await click(/选择 X 翻转/)
      await click('Q1 第 2 拍 空格')
      await click('试跑验收')
      await expect(page.getByRole('status').filter({ hasText: '理想态与读出复核通过' })).toBeVisible()
      await click('下一关')
      await expect(page.locator('.mission-brief')).toContainText('一拍相连')
      await view('studio-unconnected')
      await click('一键调优并试跑')
      await expect(page.locator('.copilot-turn')).toContainText('已本地试跑')
      await click('试跑验收')
      await expect(page.locator('.mission-brief')).toContainText('辅助完成')
      await load(projectFile(blank(4), { bpm: 169, mix: 'keys', objective: null }))
      await expect(button(/169 BPM/)).toBeVisible()
      await reload()
      await click('退出闯关，回到原稿')
      await expect(button(/88 BPM/)).toBeVisible()
      await expect(button('改目标')).toBeVisible()
      await click('保存')
      assert.deepEqual(await check('导出匿名谱面 JSON'), spec)
    },
    { width: 1280, height: 900 },
  )
  await run('assistant-studio', async ({ page, button, click, check, view }) => {
    const last = page.locator('.copilot-turn').last()
    const form = page.getByLabel('告诉助教你的目标')
    const send = async (q) => {
      const n = await page.locator('.copilot-turn').count()
      await form.fill(q)
      await form.press('Enter')
      await expect(page.locator('.copilot-turn')).toHaveCount(n + 1)
    }
    await click('一键调优并试跑')
    await expect(last).toContainText('已本地试跑')
    await click('改动对照')
    await expect(page.getByRole('dialog')).toContainText('1.0000000')
    await view('studio-assistant-edit')
    await click('关闭')
    await send('制备 110 和 001，第一项占 70%，第二项占 30%，第二项相对第一项为 90 度。最多 7 个门。')
    await last.getByText('追问这版').click()
    await send('把第二项改成 40%，相位不变。')
    await last.getByText('追问这版').click()
    await send('保持比例，只给后一支再增加 45 度的相位。')
    await view('studio-assistant-follow')
    await last.getByText('采用并试跑').click()
    await click('保存')
    const { score } = readProject(await check('导出匿名谱面 JSON'))
    const shape = shapeOf(score)
    assert.ok(score.notes.length <= 7)
    assert.ok(Math.abs(shape.weights[1] / shape.weights[6] - 2 / 3) < 1e-7)
    assert.ok(Math.abs(((shape.phases[1] - shape.phases[6] + 720) % 360) - 135) < 1e-7)
    await click('关闭')
    await send('Q0 和 Q2 的 ZZ 关联是多少？')
    await last.getByRole('button', { name: /本地采样核验/ }).click()
    await expect(last.locator('.obs-trial')).toContainText('为负 512 次')
    await view('studio-assistant-observe')
    await click('清除编排对话')
    await click('清除对话')
    await expect(page.locator('.copilot-turn')).toHaveCount(0)
    await expect(button('撤销编排')).toBeEnabled()
  })
  await run(
    'fill-home',
    async ({ page, button, click, check, view, reload }) => {
      await expect(page.getByRole('heading', { name: '补全缺拍', exact: true })).toBeVisible()
      await view('studio-gaps')
      const paper = await check('导出题目')
      assert.equal(paper.slots.length, 2)
      const keys = page.locator('.gap-options button')
      await keys.filter({ hasText: '叠加' }).click()
      await click('下个空位')
      await reload()
      await expect(button(/选择位置 B/)).toHaveAttribute('aria-pressed', 'true')
      await keys.filter({ hasText: 'CX' }).filter({ hasText: 'Q1 → Q2' }).click()
      await expect(page.locator('.gap-solved')).toContainText('复原成功')
      const proof = await check('导出解法')
      assert.deepEqual(proof.card, paper)
      assert.equal(proof.combinations, 16)
      await click('听目标')
      await expect(button('目标播放中')).toBeVisible()
      await click('听当前')
      await expect(button('当前播放中')).toBeVisible()
      await view('studio-gap-win')
      await click('撤销')
      await expect(page.locator('.gap-solved')).toHaveCount(0)
      await click('给我一点提示')
      await click('看看可行的一步')
      await expect(page.locator('.gap-hint')).toContainText('CX Q1 → Q2')
      await keys.filter({ hasText: 'CX' }).filter({ hasText: 'Q1 → Q2' }).click()
      await expect(page.locator('.gap-solved')).toContainText('用过提示')
      await click('下一题')
      await expect(page.locator('.gap-result')).toContainText('概率吻合')
      await click(/让相位显现/)
      await expect(page.locator('.gap-toggle>b')).toHaveText('XX')
      await view('studio-gap-phase')
      await click('自己出题')
      await page.locator('.hide-keys button').first().click()
      await view('studio-set-gap')
      const own = await check('只导出题目')
      assert.equal(own.slots.length, 1)
      await click('关闭')
      const upload = async (obj) =>
        page.getByLabel('缺拍题目 JSON').setInputFiles({
          name: 'fill.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(obj)),
        })
      await upload({ ...own, unexpected: 1 })
      await expect(page.locator('.gap-gallery [role=alert]')).toBeVisible()
      await upload(own)
      await expect(page.locator('.gap-piano')).toContainText('自选谱面')
      await keys.filter({ hasText: '叠加' }).click()
      await click('带回编排台')
      await expect(page.locator('.pinned-goal')).toContainText('理想态达标')
    },
    { entry: '/#quest/fill', width: 320, height: 740 },
  )
  await run(
    'before-load',
    async ({ page, button, click, view, reload, check }) => {
      const created = projectFile(blank(2), { mix: 'wave', bpm: 83, objective: readSketch('01 2;10 1') })
      await click('保存')
      await page.locator('dialog input[type=file]').setInputFiles({
        name: 'project.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(created)),
      })
      await expect(button(/83 BPM/)).toBeVisible()
      await click('闯关')
      await click('进入第 1 关')
      await click(/选择 X 翻转/)
      await click('Q1 第 2 拍 空格')
      await page.goto(new URL('#research/decision', page.url()).href)
      await click('看 A 的线路')
      await view('studio-reading')
      await click('载入编排台')
      await expect(page.locator('.pinned-goal')).toContainText('理想态达标')
      await reload()
      await click('作品架')
      await page.getByText(/载入前的草稿 ·/).click()
      assert.deepEqual(await check('导出原稿 1'), created)
      await view('studio-recover-before')
      await click('清空载入前的草稿')
      await expect(button('保留草稿')).toBeFocused()
      await click('保留草稿')
      await expect(button('清空载入前的草稿')).toBeFocused()
      await click('恢复草稿 1')
      await expect(button(/83 BPM/)).toBeVisible()
      await click('闯关')
      await click('继续本关')
      await expect(button('试跑验收')).toBeEnabled()
      await click('退出闯关，回到原稿')
      await expect(page.locator('.play-title h1')).toBeFocused()
      await click('保存')
      assert.deepEqual(await check('导出匿名谱面 JSON'), created)
    },
    { width: 390, height: 844 },
  )
  await run(
    'sweep-lab',
    async ({ page, button, click, view, check, download }) => {
      await click('调参实验')
      const degree = page.getByLabel('选定角度'),
        target = page.getByLabel('目标百分比')
      await expect(degree).toHaveValue('90')
      await degree.fill('721')
      await target.fill('35')
      await expect(button('采用此角度并试跑')).toBeDisabled()
      await expect(button('导出复算 JSON')).toBeDisabled()
      await expect(degree).toHaveValue('721')
      await degree.fill('')
      await degree.pressSequentially('-45')
      await expect(degree).toHaveValue('-45')
      await target.fill('125')
      await expect(button('采用此角度并试跑')).toBeDisabled()
      await target.fill('75')
      await click(/推荐解/)
      await expect(degree).toHaveValue('120')
      await click('本地逐点采样')
      await view('studio-sweep-trial')
      const report = await check('导出复算 JSON')
      assert.equal(report.samples.rows.length, 24)
      assert.equal(report.selected.deg, 120)
      const csv = (await download('逐点 CSV', '.csv')).toString().trim().split(/\r?\n/)
      for (const [j, row] of report.samples.rows.entries()) {
        assert.deepEqual(csv[j + 1].split(',').slice(13).map(Number), row.counts)
      }
      await click('比较两种解')
      const display = page.locator('.basis-rate strong')
      await expect(display).toHaveText('50.00%')
      await click(/自动选基/)
      await expect(display).toHaveText('93.30%')
      await view('studio-sweep-compare')
      await page.keyboard.press('Escape')
      await expect(degree).toHaveValue('120')
      assert.deepEqual(await check('导出复算 JSON'), report)
      await click('采用此角度并试跑')
      await expect(page.locator('.wave-distance')).toBeVisible()
      await click('撤销编排')
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, starter())
    },
    { width: 1320, height: 920 },
  )
  await run(
    'sweep-assistant',
    async ({ page, button, click, view, check }) => {
      if (await button('问助教').isVisible()) await click('问助教')
      const field = page.getByLabel('告诉助教你的目标')
      async function ask(q) {
        await field.fill(q)
        await field.press('Enter')
      }
      await ask('只让 001 和 110 亮，概率 7 比 3')
      await click('追问这版')
      await ask('只改 RY，让 Q0 读到 1 的概率达到 75%')
      await expect(page.locator('.sweep-quote')).toContainText('助教草稿')
      await view('studio-sweep-prompt')
      const a = await check('导出复算 JSON')
      assert.ok(Math.abs(a.selected.value - 0.75) < 1e-10)
      await click('采用整份并试跑')
      await expect(page.locator('.wave-distance')).toBeVisible()
      await ask('扫描 RZ，看看 XX 关联')
      await expect(page.locator('.copilot-bottom [role=alert]')).toContainText('找不到')
      await ask('只改 RY，让 Q0 读到 1 的概率达到 30%')
      const b = await check('导出复算 JSON')
      assert.deepEqual(b.spec.source, a.selected.score)
      assert.ok(Math.abs(b.selected.value - 0.3) < 1e-10)
      await page.getByLabel('Q0 测量方向', { exact: true }).selectOption('Y')
      await expect(page.locator('.sweep-status')).toContainText('不可达')
      await click('换个读法')
      await view('studio-sweep-witness')
      await click('关闭')
      await click('设置编排约束')
      await page.getByLabel('锁定原线路的逻辑变换与读出方向').check()
      await click('应用到之后的请求')
      await ask('只改 RY，让 Q0 读到 1 的概率达到 30%')
      await expect(button('采用此角度并试跑')).toBeDisabled()
      await expect(page.locator('.sweep-apply')).toContainText('锁定')
      await click('关闭')
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, a.selected.score)
    },
    { width: 390, height: 844 },
  )
  await run(
    'ry-replication',
    async ({ page, button, click, check, download, view, reload }) => {
      await click('调参实验')
      await page.getByRole('link', { name: '看天衍复测' }).click()
      await expect(page.locator('.ry-live')).toContainText('342 / 512')
      await click('看 240°')
      await page.getByLabel('十点拟合').check()
      await expect(page.locator('.ry-live')).toContainText('留出点')
      await view('studio-ry-grid')
      await click('测 X')
      await expect(page.locator('.ry-success')).toContainText('935 / 1024')
      await reload()
      await expect(page.locator('.ry-live')).toContainText('460 / 512')
      await click('对比两解的全部读出方向')
      await expect(page.locator('.basis-rate strong')).toHaveText('93.30%')
      await click('关闭')
      await click('揭开复测结果')
      await expect(page.locator('.ry-checks')).toContainText('1.27')
      await view('studio-ry-proof')
      const report = await check('导出整轮 JSON')
      assert.equal(report.total, 28672)
      assert.equal((await download('全部计数 CSV', '.csv')).toString().trim().split('\n').length, 53)
      await click(/128\.7°.*777/)
      await view('studio-ry-circuit')
      const row = await check('下载记录 JSON')
      assert.deepEqual(row.logical, [247, 777])
      assert.equal(row.entry.score.notes[0].deg, 128.7)
      await click('载入编排台')
      await expect(button(/RY.*128\.7/)).toBeVisible()
      await click('调参实验')
      await expect(page.getByLabel('选定角度')).toHaveValue('128.7')
      await click('关闭')
      await click('撤销编排')
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, starter())
    },
    { width: 390, height: 844 },
  )
  await run(
    'multi-branches',
    async ({ page, click, view, download, check }) => {
      const turns = page.locator('.copilot-turn'),
        last = turns.last()
      const input = page.getByLabel('告诉助教你的目标')
      const send = async (q, follow = false) => {
        if (follow) await last.getByText('追问这版').click()
        const n = await turns.count()
        await input.fill(q)
        await input.press('Enter')
        await expect(turns).toHaveCount(n + 1)
      }
      await send(
        '请只让 100、010、001 亮，概率 5 比 3 比 2，第二项相位 90°，第三项相位 -90°，最多 20 个门，最后测 YXZ。',
      )
      await expect(last.locator('.accept-score')).toBeInViewport({ ratio: 0.96 })
      await last.getByText('核对权重').click()
      const table = (await download('导出权重与相位表', '.txt')).toString('utf8')
      assert.equal(table.trim(), '100 5 0\n010 3 90\n001 2 -90')
      await view('branch-goals')
      await click('关闭')
      await send('把第二项改成 40%，第三项相位再加 45°。', true)
      await expect(last.locator('.branch-table tbody tr').nth(2)).toContainText('-45°')
      await send('权重改成2:3:5，保持相位，最后都测 X。', true)
      await expect(last.locator('.branch-table tbody tr').nth(0)).toContainText('20.00%')
      await view('branch-follow')
      await last.locator('.accept-score').click()
      await expect(last).toContainText('已本地试跑')
      await send('顺序改成 001、100、010，权重改成5:2:3，相位保持不变。')
      await expect(last.locator('.branch-table tbody tr').nth(2)).toContainText('90°')
      await expect(last).toContainText('XXX')
      await send('只把 Q0 改成 Y 基', true)
      await expect(last).toContainText('XXY')
      await send('第三项相位再加 π/2', true)
      await expect(last.locator('.branch-table tbody tr').nth(2)).toContainText('180°')
      await send('001、010、100 按 50%:30%:30%。')
      await expect(last).toContainText('100%')
      await expect(last.locator('.accept-score')).toHaveCount(0)
      await click('保存')
      const { score } = readProject(await check('导出匿名谱面 JSON'))
      assert.deepEqual(score.axes, ['X', 'X', 'X'])
      const target = shapeOf(score)
      assert.ok(Math.abs(target.weights[1] - 50) < 1e-7)
      await click('关闭')
    },
    { width: 1440, height: 960 },
  )
  await run(
    'duet-studio',
    async ({ page, click, button, view, check }) => {
      const field = page.getByLabel('告诉助教你的目标')
      await field.fill('只让 001 和 110 亮，概率 7 比 3')
      await field.press('Enter')
      await click('改动对照')
      const screen = page.getByRole('dialog')
      const cursor = screen.getByLabel('对照拍号')
      await expect(screen.locator('.duet-line')).toHaveCount(2)
      await view('studio-duet')
      await click('对照回到起点')
      await expect(cursor).toHaveValue('0')
      await expect(screen.getByText('全部从零开始')).toHaveCount(2)
      await click('对照后一拍')
      await expect(cursor).toHaveValue('1')
      await button('对照前一拍').press('Space')
      await expect(button('对照前一拍')).toBeFocused()
      await expect(cursor).toHaveValue('0')
      await button('对照前一拍').press('Enter')
      await expect(cursor).toHaveValue('0')
      await click('听原稿')
      await click('播放对照')
      await expect.poll(async () => Number(await cursor.inputValue())).toBeGreaterThan(1)
      await click('听新稿')
      await click('暂停对照')
      const paused = await cursor.inputValue()
      await click('对照静音')
      await expect(cursor).toHaveValue(paused)
      await click(/概率首次不同/)
      await expect(screen.locator('.duet-stats')).toContainText('总变差距离')
      await click('看末态')
      assert.equal(await cursor.inputValue(), await cursor.getAttribute('max'))
      await cursor.press('ArrowLeft')
      assert.equal(Number(await cursor.inputValue()), Number(await cursor.getAttribute('max')) - 1)
      await click('新稿')
      await expect(screen.locator('.split-scores section')).toHaveCount(1)
      await click('并排比较')
      await click('关闭')
      await expect(button('改动对照')).toBeFocused()
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, starter())
    },
    { width: 1366, height: 900 },
  )
  await run(
    'truth-lab',
    async ({ page, button, click, view, check, download }) => {
      const top = page.locator('.sign-study>section').first()
      await expect(top).toContainText('464 / 1024')
      await view('sign-physical')
      const archive = await check('整轮 JSON')
      assert.equal(archive.total, 24576)
      const csv = (await download('全部计数 CSV', '.csv')).toString('utf8')
      assert.equal(csv.trim().split('\n').length, 49)
      await click('全振幅仿真')
      await expect(top).toContainText('1024 / 1024')
      await click('自己找能区分的输入')
      const w = page.getByRole('dialog')
      const rate = w.locator('.basis-rate strong')
      await expect(rate).toHaveText('100.00%')
      await click('换回全零')
      await expect(rate).toHaveText('50.00%')
      await view('sign-inputs')
      await click('试 0+ 并选基')
      await expect(rate).toHaveText('100.00%')
      const audit = await check('导出输入检查')
      assert.equal(audit.selected, '0+')
      assert.equal(audit.readouts[0].basis, 'XX')
      await click('本地跑一组对照')
      await expect(w.locator('.basis-batch')).toContainText('1024 / 1024')
      await view('sign-ideal')
      const record = await check('导出 JSON')
      assert.equal(record.preparation[0].notes[0].op, 'H')
      await click('Q0 输入 1')
      await expect(rate).toHaveText('50.00%')
      await expect(w.locator('.basis-batch [role=status]')).toHaveCount(0)
      await click('换回全零')
      await click('关闭')
      await click('天衍 176')
      await click(/读 11 360 次/)
      const single = await check('下载记录 JSON')
      assert.equal(single.entry.raw[3], 360)
      await view('sign-details')
      await click('载入编排台')
      await expect(button('编译检查')).toBeVisible()
      await click('保存')
      assert.deepEqual(readProject(await check('导出匿名谱面 JSON')).score, single.entry.score)
    },
    { entry: '/#research/truth', width: 1366, height: 900 },
  )
  await run(
    'input-route',
    async ({ page, button, click, view }) => {
      for (const width of [866, 920, 930, 960, 1024, 1030, 1031]) {
        await page.setViewportSize({ width, height: 768 })
        for (const name of ['调参实验', '选基对照', '相位', '概率', '数值']) {
          const b = button(name)
          await b.click({ trial: true, timeout: 3500 })
        }
      }
      await page.setViewportSize({ width: 960, height: 768 })
      await view('input-medium')
      await click('选基对照')
      const dlg = page.getByRole('dialog')
      await dlg.getByLabel('选择对照谱面').selectOption({ label: '两轨 · 真值表相同的两种翻转' })
      await click('Q0 输入 1')
      await click('全 Y')
      await expect(dlg.getByRole('link', { name: /这一组合未实测/ })).toHaveAttribute(
        'href',
        '#research/truth?case=5',
      )
      await click('全 Z')
      await dlg.getByRole('link', { name: /查看 01 \/ ZZ/ }).click()
      await expect(page).toHaveURL(/truth\?case=2/)
      await expect(page.locator('.sign-select [aria-pressed=true]')).toHaveText('01ZZ')
      await click('自己找能区分的输入')
      await expect(dlg.locator('.probe-inputs .basis-word')).toHaveText('01')
      await expect(dlg.locator('.basis-summary .s-between b')).toHaveText('ZZ')
      await view('input-roundtrip')
    },
    { width: 960, height: 768 },
  )
  await run(
    'omit-editor',
    async ({ page, button, click, view, check }) => {
      const title = page.locator('.omit-verdict h3')
      const tell = page.getByLabel('告诉助教你的目标')
      await click('拆门试听')
      await click('先关 02 · X')
      await expect(title).toHaveText('读数变了')
      await view('omit-single')
      await click('再关 04 · X')
      await expect(title).toHaveText('最终变换相同')
      const pair = await check('导出拆门核对')
      assert.deepEqual(pair.removed, [1, 3])
      assert.equal(pair.verdict, 'equivalent')
      await click('制备态首次不同 · 2 拍')
      await click('听原稿')
      await view('omit-partner')
      await click('移去 2 个门并载入')
      await expect(page.locator('.player-stage .note')).toHaveCount(3)
      await click('撤销编排')
      await expect(page.locator('.player-stage .note')).toHaveCount(5)
      await tell.fill('拿掉第 2 拍的 X 会怎样？')
      await tell.press('Enter')
      await expect(title).toHaveText('读数变了')
      await click('保留原稿')
      await expect(page.locator('.player-stage .note')).toHaveCount(5)
      for (const [script, op, expectTitle, go] of [
        ['WIRES 2; CX Q0 Q1', 'CX', '全零输入看不出差别', '换个输入找区别'],
        ['WIRES 1; H Q0; Z Q0', 'Z', '读数相同，状态有别', '换个方向看区别'],
      ]) {
        await page.locator('.roll-code').click()
        await page.getByLabel('编排代码').fill(script)
        await click('应用到谱面')
        await page.locator('.player-stage .note').last().click()
        await click('拿掉这个门会怎样？')
        await expect(title).toHaveText(expectTitle)
        await click(go)
        await expect(page.locator('.basis-rate strong')).toHaveText('100.00%')
        await view('omit-find-' + op)
        await page.keyboard.press('Escape')
        await expect(button(go)).toBeFocused()
        await click('保留原稿')
      }
      await page.setViewportSize({ width: 320, height: 740 })
      await click('拆门试听')
      await click('暂停 02 Z Q0')
      await expect(title).toHaveText('读数相同，状态有别')
      await view('omit-small')
    },
    { width: 1366, height: 930 },
  )
  await run(
    'actual-time',
    async ({ page, click, check, view, download, reload }) => {
      await click('实际时间')
      const track = page.locator('button.timing-line')
      await track.nth(1).click()
      await expect(track.nth(1)).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('main')).toContainText('27.845 秒')
      await expect(page.locator('main')).toContainText('03:18:25.801')
      await view('device-start')
      const report = await check('复测 JSON')
      assert.deepEqual(report.closest, { periods: [2, 3], submissionGapMs: 4796000, startGapMs: 27845 })
      const file = (await download('复测 CSV', '.csv')).toString('utf8')
      assert.equal(file.split('"2","console"').length - 1, 8)
      await page.setViewportSize({ width: 320, height: 720 })
      await reload()
      await expect(track.nth(1)).toHaveAttribute('aria-pressed', 'true')
      await view('device-start-small')
      await click('按批次')
      await expect(page.locator('.period-picks button').nth(1)).toHaveAttribute('aria-pressed', 'true')
      await view('device-frequencies')
    },
    { entry: '/#research/stability', width: 1366, height: 940 },
  )
  await run(
    'trial-small',
    async ({ page, click, view }) => {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height })
        await click('一键调优并试跑')
        const turn = page.locator('.copilot-turn').last()
        await expect(turn).toContainText('已本地试跑 512 次')
        const log = turn.locator('.turn-result')
        await expect(log).toContainText('逻辑门 5 → 3')
        await expect(log).toBeInViewport({ ratio: 0.95 })
        await view('tune-' + width)
        await log.getByText('改动对照').click()
        await click('回到谱面')
        await log.getByText('恢复原稿').click()
        await expect(page.locator('.player-stage .note')).toHaveCount(5)
      }
    },
    { width: 320, height: 568 },
  )
  await run(
    'offline-status',
    async ({ page, context, click, view }) => {
      await click(/查看运行状态/)
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('本版离线文件已就绪')
      await expect(dialog).toContainText(proof.content.slice(0, 12))
      await view('status-connected')
      await click('关闭')
      await page.setViewportSize({ width: 320, height: 660 })
      await context.setOffline(true)
      await click('入门与说明')
      await click('查看运行状态与离线缓存')
      await expect(dialog).toContainText('本版离线文件已就绪')
      await expect(dialog).toContainText('本次未连通')
      await view('status-offline')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    },
    { width: 1200, height: 800 },
  )
  await run(
    'slow-tune',
    async ({ page, click, view, button }) => {
      const held = Promise.withResolvers()
      await page.route('**/api/compile', async (route) => {
        await held.promise
        await route.continue().catch(() => {})
      })
      try {
        await click('一键调优并试跑')
        const run = page.locator('.turn-result')
        await expect(run).toContainText('逻辑门 5 → 3')
        await expect(button('停止')).toBeVisible()
        await click('停止')
        await expect(button('一键调优并试跑')).toBeEnabled()
        await expect(page.locator('.copilot-turn')).toHaveCount(1)
        await click('改动对照')
        await click('回到谱面')
      } finally {
        held.resolve()
      }
      await expect(page.locator('.note-grid .note')).toHaveCount(3)
      await view('slow-tune-retained')
      await click('查看这次采样')
      await expect(page).toHaveURL(/book\/scores/)
    },
    { width: 390, height: 844 },
  )
  await run('pocket-files', (lab) => pocketTests(browser, lab))
  // Further journeys share only the release under test. Each uses a new origin.
  assert.deepEqual(proof.externalRequests, [])
  assert.deepEqual(proof.errors, [])
  assert.deepEqual(proof.violations, [])
  console.log(
    'Studio passed',
    proof.flows.length,
    'flows',
    proof.states.length,
    'views',
    proof.states.filter((s) => s.axe).length,
    'axe scans',
  )
} finally {
  writeFileSync(join(results, 'studio-browser.json'), JSON.stringify(proof, null, 2) + '\n')
  await browser.close()
}
