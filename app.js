;(() => {
  'use strict'
  const one = (id) => document.getElementById(id)
  const all = (selector) => Array.from(document.querySelectorAll(selector))
  const { probabilities, records, classify } = window.QITS
  const params = new URLSearchParams(location.search)
  let lang = params.get('lang') === 'en' ? 'en' : 'zh'
  let dark = ['dark', 'light'].includes(params.get('theme'))
    ? params.get('theme') === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches
  let flip = true,
    step = 0,
    prompt = 0,
    noticeTimer
  const bilingual = (cn, en) => (lang === 'en' ? en : cn)
  const repo = 'https://github.com/yuxuan6426/q-its-studio'
  const studio = 'https://qits.yuxuan.wiki/'
  const entries = all('[data-i18n]')
  const content = {
    zh: Object.fromEntries(entries.map((el) => [el.dataset.i18n, el.textContent])),
    en: {
      repairKicker: 'REPAIR REPLAY · 3 QUBITS',
      repairTitle: 'Why did four outcomes appear instead of two?',
      repairGoal:
        'Prepare 010 and 101 with a 60/40 split and a +90° phase on the second term relative to the first.',
      repairDraft: '01 Draft',
      repairFix: '02 Repair',
      repairRun: '03 Sample',
      repairFile: 'Inspect both circuits and the counts ↗',
      repairNote:
        'Offline replay with no model or cloud requests. The state vector verifies phase. Z-basis counts only check probabilities.',
      skip: 'Skip to the experiment',
      navValue: 'Why Q-ITS',
      secValue: 'Why Q-ITS',
      navStudio: 'Studio',
      navResults: 'Hardware',
      navFlow: 'Architecture',
      navStart: 'AI-Native',
      secStart: 'AI-Native',
      product: 'Quantum Inquiry Tutoring Studio',
      headline1: 'Build circuits,',
      headline2: 'reveal the phase',
      stop: '.',
      lede: 'A Z-basis chart hides phase. Place gates beat by beat in the browser, switch measurement bases, diff AI edits locally, and check predictions against Tianyan-176 raw counts.',
      play: 'Open studio',
      quickCopy: 'Copy AI prompt',
      heroNote: 'Zero-key local physics · Apache-2.0 ·',
      heroAgent: 'Agent reuse chains ↓',
      expTitle: 'What does Z change?',
      reset: 'Reset',
      axis: 'Readout',
      base: 'Original',
      ideal: 'Ideal probabilities',
      valueHeading: 'Make phase visible. Keep every number verifiable.',
      valueLead:
        'Unite beat-by-beat quantum intuition, real superconducting hardware archives, and agent-ready verification tools in one zero-key studio.',
      val1Title: 'See beyond Z-basis histograms',
      val1Body:
        'Follow 1–6 qubit amplitudes, phase flips, arbitrary basis rotations, omit-gate audio, and gap puzzles beat by beat instead of guessing from final bars.',
      val2Title: 'Compare ideal math with Tianyan-176',
      val2Body:
        'Bundled simulator and Tianyan-176 raw counts plus QCIS instructions let anyone inspect and recompute noise and depth effects offline without an account.',
      val3Title: 'Shared verified core for humans & agents',
      val3Body:
        'Every assistant proposal is locally re-simulated before you apply it; AGENTS.md, llms.txt, offline replay CLI, and qits.edit.2 schemas make reuse immediate.',
      storyHeading: 'From the first gate to the raw counts.',
      step1: 'Place a gate, watch every beat',
      step2: 'Ask the assistant, diff every beat',
      step3: 'Inspect hardware & QCIS side by side',
      expand: 'Enlarge ↗',
      obsHeading: 'Will it work on hardware?',
      obsLead:
        'Each study locked its decision rule before execution. Accuracy counts are computed directly from 1,024 raw shots per backend per study.',
      why: 'Why change the basis?',
      origin:
        'H and CX create 00 and 11 amplitudes with the same sign. Adding Z on Q0 flips the sign of 11 while leaving both Z probabilities completely unchanged.',
      meaning:
        'ZZ reads squared magnitudes only. In XX the two components interfere constructively or destructively, turning the hidden minus sign into a clear readout flip.',
      lesson: 'Try the guided lesson ↗',
      caseA: 'The phase a truth table missed',
      caseADetail: 'Prepare 0+ and measure XX. Guess circuit A if both bits match, or B if they differ.',
      caseB: 'Two angles, the same 75%',
      caseBDetail:
        'A 120° or 240° rotation gives a 75% chance of 1 in Z. Measure X instead: guess 120° for 0, or 240° for 1.',
      calc: 'Show the arithmetic',
      replay: 'Replay study ↗',
      raw: 'Inspect raw JSON ↗',
      caveat:
        'Archived observations only. The two studies differ in preparation, physical qubits, and depth; measured rates apply strictly to their batches.',
      flowHeading: 'Three layers, clear boundaries.',
      local: '01 · Zero-Key Browser Core',
      localBody:
        'Place gates, inspect phase, switch bases, sample locally, browse archives, and export standalone offline HTML files in your browser with no account or key.',
      agentLayer: '02 · AI-Native & Agent Reuse Layer',
      agentLayerBody:
        'Provides AGENTS.md, llms.txt, the offline check-report.mjs verifier, 13 numerical reference audits, and the qits.edit.2 schema for coding agents and Apache-2.0 reuse.',
      cloud: '03 · Explicit External Boundaries',
      cloudBody:
        'The optional assistant supports local rules, a shared endpoint, or browser-worker BYOK — edits apply only when you confirm. Tianyan simulators and 176 hardware require explicit human confirmation; models never submit cloud jobs.',
      flowCaption: 'FIG. 01 · System & Agent Reuse Architecture',
      setupHeading: 'Hand any workflow straight to your coding agent.',
      setupLead:
        'Paste any prompt into Google Antigravity, Codex, Claude Code, or Cursor to clone into a permanent folder, run an isolated build, audit Tianyan-176 data, or reuse the TypeScript core. Requires Git, Bash, and Conda.',
      reuseGuide: 'Agent Reuse Guide',
      guide: 'Quick Start Guide',
      install: 'Run locally',
      repeat: 'Audit Tianyan',
      create: 'Offline kit',
      reuse: 'Reuse core',
      copy: 'Copy prompt',
      repoLink: 'GitHub Repo ↗',
      back: 'Back to top ↑',
    },
  }
  const rows = [
    {
      image: 'studio',
      hash: '#play',
      zh: [
        '打开「三轨合奏」并进入「拆门试听」：关掉第 2 拍的 X，概率峰立刻从 000 / 111 移到 011 / 100；再关掉第 4 拍的 X，两个峰再次回到原位。',
        '三轨合奏编排台与实时理想概率分布',
        '打开编排台',
      ],
      en: [
        'Open 三轨合奏 and mute X on beat 2 in 拆门试听: peaks jump from 000 / 111 to 011 / 100. Mute X on beat 4 as well and the original peaks return.',
        'Three-wire composer score and ideal probability distribution',
        'Open the composer',
      ],
    },
    {
      image: 'duet',
      hash: '#play',
      zh: [
        '对助教说出目标「只让 001 和 110 亮，概率 7 比 3」，再用「改动对照」拖动播放头，一眼定位新旧两版第一次分叉的那一拍，核对无误再采用。',
        '原稿与 7 比 3 改稿逐拍对照',
        '去编排台试改稿',
      ],
      en: [
        'Ask the assistant for “只让 001 和 110 亮，概率 7 比 3” (70/30 weights on 001 and 110). Scrub the beat-by-beat diff to locate the exact first divergence before applying.',
        'Original score vs. 70/30 revision diff',
        'Try a revision',
      ],
    },
    {
      image: 'notebook',
      hash: '#book/samples/my0ej5nw~my0gtiog',
      zh: [
        '两条线路在同一测量基下给出完全相同的直方图。在实验簿打开「同概率，不同相位」，并排核对原生指令（QCIS）与测量基，决定下一步该测哪一基。',
        '实验簿中两次独立运行的并排对照',
        '打开这组记录',
      ],
      en: [
        'Two runs yield identical counts in one basis. Compare their native QCIS instructions and measurement axes side by side in the notebook to choose your next basis.',
        'Side-by-side archived runs in the notebook',
        'Open these records',
      ],
    },
  ]
  const setup = () => {
    const base = bilingual(
      `请检查固定永久目录 ~/Projects/q-its-studio（Windows 使用 Git Bash 主目录）；若不存在则从 ${repo} 克隆 main 分支，若已存在先核对来源并保留本地改动。不要使用临时目录或按日期生成的会话目录。先阅读 AGENTS.md 与 docs/agent-reuse.md。`,
      `Check the permanent directory ~/Projects/q-its-studio (Git Bash home on Windows). If missing, clone main from ${repo} there; otherwise verify the remote and preserve local changes. Never use temp or dated session folders. Read AGENTS.md and docs/agent-reuse.en.md first. `,
    )
    return [
      base +
        bilingual(
          '按 docs/quickstart.md 执行 bash scripts/isolated.sh build 与 bash scripts/isolated.sh start（仅绑定 127.0.0.1 回环地址），留空所有模型与云密钥，不调用外部服务。核验 /api/health 后返回本机编排台链接。',
          'Follow docs/quickstart.en.md to run bash scripts/isolated.sh build and bash scripts/isolated.sh start on 127.0.0.1 loopback only, leaving all keys unset. Verify /api/health and return the local studio link.',
        ),
      base +
        bilingual(
          '读取 docs/input-checks.md 与 src/content/sign-study.json，只取 primary 批次的 0+ 输入与 XX 读出，按 A 两位相同、B 两位相异的预定规则分别复算 tianyan_sw 与 tianyan176 的判对次数，并运行 bash scripts/isolated.sh recompute audit/example.json。给出四格计数、算式与适用边界，不提交云任务。',
          'Read docs/input-checks.md and src/content/sign-study.json. Select primary batches, input 0+ and XX readout only. Count equal bits for A and unequal bits for B on both tianyan_sw and tianyan176, and run bash scripts/isolated.sh recompute audit/example.json. Report raw counts, arithmetic, and limitations without submitting jobs.',
        ),
      base +
        bilingual(
          '运行 bash scripts/isolated.sh samples，再执行 bash scripts/isolated.sh recompute test-results/pocket/hardware.html。核对通过后返回三份单文件离线 HTML 的路径，全程不连接模型或量子云。',
          'Run bash scripts/isolated.sh samples, then bash scripts/isolated.sh recompute test-results/pocket/hardware.html. Confirm verification passes and return the paths to the three standalone offline HTML files without calling any model or cloud.',
        ),
      base +
        bilingual(
          '分析 src/composer/wave.ts、src/composer/observe.ts、tools/replay.mjs 与 NOTICE / THIRD_PARTY_NOTICES.md，为我当前项目制定按 Apache-2.0 复用状态矢量演化、任意基投影与离线 JSON 校验器的最小集成方案及本地测试命令。',
          'Inspect src/composer/wave.ts, src/composer/observe.ts, tools/replay.mjs, NOTICE, and THIRD_PARTY_NOTICES.md. Propose a minimal Apache-2.0 plan to reuse state-vector evolution, basis projection, and offline JSON verification in my current project, including attribution and unit tests.',
        ),
    ]
  }
  const create = (kind, name, text) => {
    const el = document.createElement(kind)
    if (name) el.className = name
    if (text !== undefined) el.textContent = text
    return el
  }
  const states = ['00', '01', '10', '11']
  const columns = states.map((state, i) => {
    const col = create('div', 'column'),
      bars = create('div', 'bars'),
      base = create('i', 'bar original'),
      now = create('i', 'bar current'),
      number = create('small')
    base.style.height = probabilities(0, false)[i] * 200 + '%'
    bars.append(base, now)
    col.append(number, bars, create('b', '', state))
    one('plot').append(col)
    return { now, number }
  })
  const pct = (n) => Number((n * 100).toFixed(2)) + '%'
  function paintCircuit() {
    const angle = Number(one('angle').value)
    const prediction = probabilities(angle, flip)
    const axis = angle === 90 ? 'X' : angle === 0 ? 'Z' : angle + '°'
    all('.read').forEach((el) => {
      el.textContent = axis
    })
    one('angleNumber').textContent = angle + '°'
    one('angle').setAttribute(
      'aria-valuetext',
      angle + '° ' + (angle === 90 ? 'XX' : angle === 0 ? 'ZZ' : bilingual('两轨同时旋转', 'both axes')),
    )
    all('[data-deg]').forEach((el) => el.setAttribute('aria-pressed', String(+el.dataset.deg === angle)))
    one('phase').textContent = flip ? 'Z' : '+'
    one('phase').setAttribute('aria-pressed', String(flip))
    one('phase').setAttribute(
      'aria-label',
      (flip ? 'Z' : '+') + ' · ' + bilingual('相位门', 'Phase gate'),
    )
    one('phase').title = flip
      ? bilingual('移除 Z 门', 'Remove Z gate')
      : bilingual('加入 Z 门', 'Add Z gate')
    one('ket').textContent = '|ψ⟩ = (|00⟩ ' + (flip ? '−' : '+') + ' |11⟩) / √2'
    one('current').textContent = flip
      ? bilingual('加 Z 后', 'With Z')
      : bilingual('已移除 Z', 'Z removed')
    columns.forEach(({ now, number }, i) => {
      now.style.height = prediction[i] * 200 + '%'
      number.textContent = pct(prediction[i])
    })
    const unchanged = bilingual(
      '现在两版完全一样。点一下线路里的「+」补回 Z，再切换测量方向。',
      'The circuits now match. Press + to put Z back, then change the readout.',
    )
    const start = bilingual(
      '两版都只亮 00 和 11。点 XX，看看藏在相位里的差别。',
      'Both show only 00 and 11. Choose XX to reveal the phase difference.',
    )
    const end = bilingual(
      '加 Z 后只亮 01 和 10。点一下 Z 把它拿掉，再看两个峰回到哪里。',
      'With Z, only 01 and 10 remain. Click Z to remove it and see where the peaks return.',
    )
    const middle = bilingual(
      `两轨从 Z 同时向 X 转动 ${angle}°。加 Z 后，两位读数不同的概率为 ${pct(prediction[1] + prediction[2])}。`,
      `Turn both axes ${angle}° from Z toward X. With Z added, the outcomes differ with probability ${pct(prediction[1] + prediction[2])}.`,
    )
    one('note').textContent = !flip ? unchanged : angle === 0 ? start : angle === 90 ? end : middle
    one('plotText').textContent =
      bilingual(
        ' 原电路为 00 和 11 各 50%。当前电路 ',
        ' Original 00 and 11 each 50%. Current circuit ',
      ) + states.map((x, i) => x + ' ' + pct(prediction[i])).join(', ')
  }
  function paintStep() {
    const item = rows[step]
    const [text, alt, link] = item[lang]
    all('[data-step]').forEach((el) => el.setAttribute('aria-pressed', String(+el.dataset.step === step)))
    one('stepText').textContent = text
    one('screenCaption').textContent = alt
    one('screen').alt = alt
    one('screen').src = one('screenLink').href = 'assets/' + item.image + '.png'
    one('stepLink').href = studio + item.hash
    one('stepLink').firstElementChild.textContent = link
  }
  function paintRecords() {
    const labels = [bilingual('全振幅仿真', 'Full-state simulator'), bilingual('天衍 176', 'Tianyan 176')]
    all('[data-case]').forEach((article) => {
      const key = article.dataset.case,
        compare = article.querySelector('.compare'),
        breakdown = article.querySelector('.calculation')
      compare.replaceChildren()
      const calculations = []
      records[key].forEach((r, i) => {
        const terms = classify(key, r)
        const correct = terms[0] + terms[1],
          total = r.flat().reduce((x, y) => x + y, 0)
        const section = create('div'),
          row = create('div', 'measure'),
          bar = create('div', 'meter'),
          fill = create('i')
        const value = create('strong', '', correct.toLocaleString('en-US'))
        value.append(create('small', '', ' / ' + total.toLocaleString('en-US')))
        row.append(create('span', '', labels[i]), value)
        fill.style.width = (correct / total) * 100 + '%'
        bar.append(fill)
        section.append(row, bar)
        compare.append(section)
        const names = key === 'sign' ? ['A', 'B'] : ['120°', '240°']
        const math =
          key === 'sign' ? `(${r[0][0]} + ${r[0][3]}) + (${r[1][1]} + ${r[1][2]})` : terms.join(' + ')
        calculations.push(
          [
            labels[i],
            ...r.map((v, j) => names[j] + '   [' + v.join(', ') + ']'),
            math + ' = ' + correct,
          ].join('\n'),
        )
      })
      const order = key === 'sign' ? '00, 01, 10, 11' : '0, 1'
      breakdown.textContent =
        bilingual('计数顺序  ', 'Outcome order  ') + order + '\n\n' + calculations.join('\n\n')
    })
  }
  function paintPrompt() {
    all('[data-prompt]').forEach((el) =>
      el.setAttribute('aria-pressed', String(+el.dataset.prompt === prompt)),
    )
    one('promptText').textContent = setup()[prompt]
    one('copyResult').textContent = ''
  }
  function paintTheme() {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    const src = 'assets/flow' + (lang === 'en' ? '.en' : '') + (dark ? '.dark' : '') + '.svg'
    one('diagram').src = one('diagramLink').href = src
    one('diagram').alt = bilingual(
      'Q-ITS 三层架构蓝图：零密钥浏览器核心、AI-Native 与 Agent 复用协议层、以及显式授权云端边界',
      'Q-ITS three-layer architecture blueprint: zero-key browser core, AI-native and agent reuse layer, and explicit external boundaries',
    )
    one('theme').title = dark
      ? bilingual('切换浅色模式', 'Use light theme')
      : bilingual('切换深色模式', 'Use dark theme')
    one('theme').setAttribute('aria-label', one('theme').title)
  }
  let round = 0
  function paintRepair() {
    const example = window.QITS.repair
    const sampled = round === 2
    const labels = [
      bilingual('首稿未通过', 'Draft rejected'),
      bilingual('目标态已通过复核', 'Target state verified'),
      bilingual('天衍全振幅仿真', 'Tianyan full-state simulation'),
    ]
    const details = [
      bilingual(
        '首稿用了两个 H 门，产生四个等概率结果。010 只有 25%，101 完全没有出现。系统把概率和相位偏差反馈给模型。',
        'Two H gates produced four equal peaks. The chance of 010 was 25% and 101 was missing. Q-ITS sent the probabilities and phase differences back to the model.',
      ),
      bilingual(
        '模型改为描述目标态。程序先用 RY 分配权重，再用两个 CX 和一个 X 选出位串，最后用 RZ 设置相对相位。',
        'The model returned a target state. Q-ITS set the weights with RY, selected the two bit strings with two CX gates and X, then set their relative phase with RZ.',
      ),
      bilingual(
        '在天衍仿真机上独立采样 2,048 次。010 占 60.69%，101 占 39.31%，其他位串均为零。',
        'In 2,048 simulator shots, 010 accounted for 60.69% and 101 for 39.31%. No other bit string appeared.',
      ),
    ]
    one('repair-reason').textContent = details[round]
    one('repair-status').textContent = labels[round]
    one('repair-unit').textContent = sampled
      ? bilingual('次数 / 2,048', 'Shots / 2,048')
      : bilingual('理想概率', 'Ideal probability')
    one('repair-gates').textContent = sampled
      ? 'tianyan_sw  ·  ZZZ  ·  2,048 shots'
      : (round ? example.after : example.before)
          .split(String.fromCharCode(10))
          .filter((s) => !/^(WIRES|STEPS|READ)/.test(s))
          .map((s) => s.replace(/^@\d+ /, ''))
          .join('  →  ')
    const plot = one('repair-bars')
    plot.replaceChildren()
    const probs =
      round === 0
        ? [0, 0.25, 0.25, 0, 0.25, 0, 0, 0.25]
        : round === 1
          ? [0, 0, 0.6, 0, 0, 0.4, 0, 0]
          : example.counts.map((v) => v / example.shots)
    probs.forEach((p, i) => {
      const row = document.createElement('div')
      const label = document.createElement('code'),
        track = document.createElement('div'),
        bar = document.createElement('i'),
        value = document.createElement('span')
      label.textContent = i.toString(2).padStart(3, '0')
      if (example.target.bits.includes(label.textContent)) row.className = 'desired'
      value.textContent = sampled ? String(example.counts[i]) : Math.round(p * 100) + '%'
      bar.style.width = p * 100 + '%'
      track.append(bar)
      row.append(label, track, value)
      plot.append(row)
    })
    all('[data-round]').forEach((el) =>
      el.setAttribute('aria-pressed', String(Number(el.dataset.round) === round)),
    )
  }
  all('[data-round]').forEach(
    (el) =>
      (el.onclick = () => {
        round = Number(el.dataset.round)
        paintRepair()
      }),
  )
  function paintLanguage() {
    paintRepair()
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
    const table = content[lang]
    entries.forEach((el) => (el.textContent = table[el.dataset.i18n]))
    document.title = 'Q-ITS · ' + table.product
    document.querySelector('meta[name=description]').content = table.lede
    one('guide').href = repo + '/blob/main/docs/quickstart' + (lang === 'en' ? '.en' : '') + '.md'
    one('reuseGuide').href = repo + '/blob/main/docs/agent-reuse' + (lang === 'en' ? '.en' : '') + '.md'
    one('nav').setAttribute('aria-label', bilingual('目录', 'Contents'))
    one('language').textContent = bilingual('EN', '中文')
    one('language').setAttribute('aria-label', bilingual('EN · Switch to English', '中文 · 切换到中文'))
    one('language').lang = bilingual('en', 'zh-CN')
    one('toast').textContent = ''
    paintTheme()
    paintCircuit()
    paintStep()
    paintRecords()
    paintPrompt()
  }
  function sync() {
    if (!/^https?:$/.test(location.protocol)) return
    const url = new URL(location.href)
    url.searchParams.set('lang', lang)
    url.searchParams.set('theme', dark ? 'dark' : 'light')
    history.replaceState(null, '', url.href)
  }
  async function copy(index, fast) {
    const message = setup()[index]
    clearTimeout(noticeTimer)
    one('toast').textContent = one('copyResult').textContent = ''
    try {
      await navigator.clipboard.writeText(message)
      const box = one(fast ? 'toast' : 'copyResult')
      box.textContent = bilingual('已复制提示词', 'Prompt copied')
      noticeTimer = setTimeout(() => {
        box.textContent = ''
      }, 2500)
    } catch {
      prompt = index
      paintPrompt()
      const text = one('promptText')
      text.focus()
      const range = document.createRange()
      range.selectNodeContents(text)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      one('copyResult').textContent = bilingual('请手动复制已选文字', 'Copy the selected text')
    }
  }
  one('language').onclick = () => {
    lang = lang === 'zh' ? 'en' : 'zh'
    paintLanguage()
    sync()
  }
  one('theme').onclick = () => {
    dark = !dark
    paintTheme()
    sync()
  }
  one('phase').onclick = () => {
    flip = !flip
    paintCircuit()
  }
  one('angle').oninput = paintCircuit
  one('reset').onclick = () => {
    flip = true
    one('angle').value = 0
    paintCircuit()
  }
  all('[data-deg]').forEach(
    (el) =>
      (el.onclick = () => {
        one('angle').value = el.dataset.deg
        paintCircuit()
      }),
  )
  all('[data-prompt]').forEach(
    (el) =>
      (el.onclick = () => {
        prompt = +el.dataset.prompt
        paintPrompt()
      }),
  )
  all('[data-step]').forEach(
    (el) =>
      (el.onclick = () => {
        step = +el.dataset.step
        paintStep()
      }),
  )
  one('quickCopy').onclick = () => copy(0, true)
  one('copy').onclick = () => copy(prompt, false)
  paintLanguage()
})()
