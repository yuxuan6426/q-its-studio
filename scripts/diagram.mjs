// Generate all 8 bilingual light/dark Swiss Blueprint SVGs from one deterministic layout.
// Zero external fonts, zero raster images, zero drop shadows.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const palettes = {
  light: {
    paper: '#FFFFFF',
    grid: '#F1F5F9',
    ink: '#0F172A',
    body: '#334155',
    muted: '#475569',
    line: '#CBD5E1',
    softLine: '#E2E8F0',
    hot: '#C2410C',
    tint: '#FFF7ED',
    hotEdge: '#FDBA74',
    blue: '#1E3A5F',
    slate: '#F8FAFC',
    badgeBg: '#0F172A',
    badgeInk: '#FFFFFF',
    blueBadgeBg: '#1E3A5F',
    blueBadgeInk: '#FFFFFF',
  },
  dark: {
    paper: '#0B1120',
    grid: '#162033',
    ink: '#F8FAFC',
    body: '#CBD5E1',
    muted: '#94A3B8',
    line: '#334155',
    softLine: '#1E293B',
    hot: '#F97316',
    tint: '#2A1508',
    hotEdge: '#9A3412',
    blue: '#38BDF8',
    slate: '#0F1B2E',
    badgeBg: '#F8FAFC',
    badgeInk: '#0B1120',
    blueBadgeBg: '#163A5F',
    blueBadgeInk: '#BAE6FD',
  },
}

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

for (const [theme, c] of Object.entries(palettes)) {
  for (const lang of ['zh', 'en']) {
    const tr = (zh, en) => (lang === 'zh' ? zh : en)
    const sans = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif'
    const mono = '"JetBrains Mono", "Cascadia Code", Consolas, Menlo, monospace'

    const pathEl = (d, color = c.ink, weight = 1.8, extra = '') =>
      `<path fill="none" stroke="${color}" stroke-width="${weight}" stroke-linejoin="miter" d="${d}"${extra ? ' ' + extra : ''}/>`
    const rectEl = (x, y, w, h, fill = c.paper, stroke = c.ink, weight = 1.5, extra = '') =>
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}"${extra ? ' ' + extra : ''}/>`
    const textEl = (
      x,
      y,
      str,
      size = 16,
      weight = 400,
      fill = c.ink,
      anchor = 'start',
      font = sans,
      spacing = 0,
      extra = '',
    ) =>
      `<text x="${x}" y="${y}" font-family='${font}' fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}${extra ? ' ' + extra : ''}>${esc(str)}</text>`
    const circleEl = (cx, cy, r, fill, stroke = 'none', sw = 2.6) =>
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
    const corners = (x, y, w, h, len = 14, offset = 6, sw = 2.8) =>
      pathEl(
        `M${x - offset} ${y + len}V${y - offset}H${x + len} ` +
          `M${x + w + offset} ${y + len}V${y - offset}H${x + w - len} ` +
          `M${x - offset} ${y + h - len}V${y + h + offset}H${x + len} ` +
          `M${x + w + offset} ${y + h - len}V${y + h + offset}H${x + w - len}`,
        c.hot,
        sw,
      )
    const arrow = (d, color = c.hot, dash = false) =>
      pathEl(
        d,
        color,
        2.2,
        `marker-end="url(#${color === c.hot ? 'arrow-hot' : 'arrow-blue'})"${dash ? ' stroke-dasharray="6 4"' : ''}`,
      )
    const badge = (x, y, w, h, label, bg = c.badgeBg, fg = c.badgeInk) => [
      rectEl(x, y, w, h, bg, 'none', 0),
      textEl(x + 12, y + 18, label, 12.5, 700, fg, 'start', mono, 0.8),
    ]

    function save(name, w, h, title, desc, parts) {
      const file = name + (lang === 'en' ? '.en' : '') + (theme === 'dark' ? '.dark' : '') + '.svg'
      const marker = (id, fill) =>
        `<marker id="${id}" viewBox="0 0 10 10" markerWidth="6" markerHeight="6" refX="9" refY="5" orient="auto"><path d="M0 1L10 5L0 9Z" fill="${fill}"/></marker>`
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}" lang="${lang === 'zh' ? 'zh-CN' : 'en'}">\n` +
        `<title>${esc(title)}</title>\n` +
        `<desc>${esc(desc)}</desc>\n` +
        `<defs>\n` +
        `  <pattern id="swiss-grid" width="24" height="24" patternUnits="userSpaceOnUse">${pathEl('M24 0H0V24', c.grid, 1)}</pattern>\n` +
        `  ${marker('arrow-hot', c.hot)}\n` +
        `  ${marker('arrow-blue', c.blue)}\n` +
        `</defs>\n` +
        `${rectEl(0, 0, w, h, c.paper, 'none', 0)}\n` +
        `${rectEl(1, 1, w - 2, h - 2, 'url(#swiss-grid)', c.ink, 1.8)}\n` +
        `${parts.flat(Infinity).filter(Boolean).join('\n')}\n` +
        `</svg>\n`
      writeFileSync(join('docs', 'images', file), svg, 'utf8')
    }

    // ------------------------------------------------------------------
    // 1. REPOSITORY HEADER BANNER (1200 x 320)
    // ------------------------------------------------------------------
    const chip = (x, y, w, label) => [
      rectEl(x, y, w, 28, c.slate, c.line, 1.2),
      textEl(x + w / 2, y + 18.5, label, 12.5, 600, c.body, 'middle', mono, 0.3),
    ]
    const gateBox = (cx, cy, label, signal = false) => [
      rectEl(cx - 26, cy - 26, 52, 52, signal ? c.tint : c.paper, signal ? c.hot : c.ink, 2.2),
      textEl(cx, cy + 11, label, 30, 700, signal ? c.hot : c.ink, 'middle', mono),
    ]
    const bannerChips =
      lang === 'zh'
        ? [
            chip(42, 256, 134, '1-6 轨 · 64 拍'),
            chip(186, 256, 148, '零密钥本地物理核'),
            chip(344, 256, 152, '天衍 176 实证档案'),
          ]
        : [
            chip(42, 256, 152, '1-6 QUBITS · 64B'),
            chip(204, 256, 136, 'ZERO-KEY LOCAL'),
            chip(350, 256, 150, 'TIANYAN-176 DATA'),
          ]

    save(
      'banner',
      1200,
      320,
      tr(
        'Q-ITS · 量子电路编排与实证导学台：加 Z 后在 XX 基下呈现 01/10 相位翻转',
        'Q-ITS · Quantum Inquiry Tutoring Studio: Z phase flip revealed in XX readout',
      ),
      tr(
        '瑞士蓝图头图：展示 H、CX、Z 门将贝尔态相位翻转，在 XX 读出下概率峰从 00/11 移至 01/10。',
        'Swiss blueprint banner showing H, CX and Z flipping Bell-state phase so ideal XX outcomes move from 00/11 to 01/10.',
      ),
      [
        // Left Brand & Value Proposition
        textEl(
          42,
          46,
          tr('FIG. 00 // 量子电路编排与实证导学台', 'FIG. 00 // QUANTUM INQUIRY TUTORING STUDIO'),
          13.5,
          700,
          c.hot,
          'start',
          mono,
          1.2,
        ),
        textEl(38, 158, 'Q-ITS', 112, 800, c.ink, 'start', sans, -4),
        textEl(
          42,
          198,
          tr('像排谱一样搭量子电路，用真机计数看见相位', 'Build quantum circuits beat by beat.'),
          tr(21, 21),
          700,
          c.ink,
        ),
        textEl(
          42,
          228,
          tr(
            '浏览器本地零密钥模拟 · AI 助教逐拍对照 · Agent 标准复用链',
            'Reveal hidden phase, verify edits, and compare with hardware.',
          ),
          14.5,
          400,
          c.muted,
        ),
        bannerChips,

        // Vertical Hairline Divider
        pathEl('M526 32V288', c.line, 1.5),

        // Right Panel: Circuit -> XX Readout Blueprint
        rectEl(554, 28, 608, 264, c.slate, c.ink, 1.6),
        textEl(
          574,
          56,
          tr('电路 // BELL 相位翻转对照', 'CIRCUIT // BELL PHASE FLIP'),
          13.5,
          700,
          c.body,
          'start',
          mono,
          0.9,
        ),
        textEl(
          1142,
          56,
          tr('理想 XX 读出', 'IDEAL XX READOUT'),
          13.5,
          700,
          c.hot,
          'end',
          mono,
          0.9,
        ),
        pathEl('M574 68H1142', c.softLine, 1.2),

        // Qubit Wires
        [136, 220].map((y, idx) => [
          textEl(574, y + 7, `Q${idx}`, 19, 700, c.body, 'start', mono),
          pathEl(`M612 ${y}H928`, c.blue, 2.2),
        ]),
        gateBox(660, 136, 'H', false),
        // CX Gate
        pathEl('M738 136V220', c.ink, 2.6),
        circleEl(738, 136, 7, c.ink),
        circleEl(738, 220, 15, c.paper, c.ink, 2.6),
        pathEl('M729 220H747 M738 211V229', c.ink, 2.4),
        // Focal Z Gate with Corner Brackets
        gateBox(818, 136, 'Z', true),
        corners(792, 110, 52, 52, 11, 5, 2.6),
        // X Basis Readout Boxes
        [136, 220].map((y) => [
          rectEl(882, y - 18, 36, 36, c.paper, c.blue, 1.8),
          textEl(900, y + 7, 'X', 20, 700, c.blue, 'middle', mono),
        ]),

        // Divider between circuit and readout histogram
        pathEl('M946 84V272', c.line, 1.4),

        // Mini legend above histogram
        rectEl(966, 82, 10, 10, 'none', c.muted, 1.4),
        textEl(982, 91, tr('无 Z', 'No Z'), 11.5, 600, c.muted, 'start', sans),
        rectEl(1042, 82, 10, 10, c.hot, 'none', 0),
        textEl(1058, 91, tr('加 Z', 'With Z'), 11.5, 700, c.hot, 'start', sans),

        // 4-state paired bars: outline (No Z: 00/11 = 50%) vs solid signal (With Z: 01/10 = 50%)
        [0, 1, 2, 3].map((i) => {
          const cx = 984 + i * 44
          const isBase = i === 0 || i === 3
          const isHit = i === 1 || i === 2
          const baseY = 234
          const barH = 98
          return [
            // Baseline
            pathEl(`M${cx - 17} ${baseY}H${cx + 17}`, c.line, 1.2),
            // Original circuit (outline) on left half
            isBase
              ? rectEl(cx - 14, baseY - barH, 12, barH, 'none', c.muted, 1.5, 'stroke-dasharray="3 2"')
              : rectEl(cx - 14, baseY - 3, 12, 3, c.line, 'none', 0),
            // With Z (solid hot) on right half
            isHit
              ? rectEl(cx + 2, baseY - barH, 13, barH, c.hot, 'none', 0)
              : rectEl(cx + 2, baseY - 3, 13, 3, c.line, 'none', 0),
            isHit ? textEl(cx + 8.5, baseY - barH - 9, '50%', 12, 700, c.hot, 'middle', mono) : null,
            textEl(cx, 258, i.toString(2).padStart(2, '0'), 14, 700, isHit ? c.ink : c.muted, 'middle', mono),
          ]
        }),
        textEl(
          1054,
          280,
          tr('同为 ZZ 50/50 · XX 峰翻转', 'Same ZZ 50/50 · XX peaks flip'),
          tr(11.5, 10.8),
          600,
          c.muted,
          'middle',
          mono,
        ),
      ],
    )

    // ------------------------------------------------------------------
    // 2. FIGURE 1 SYSTEM & AGENT REUSE ARCHITECTURE BLUEPRINT (960 x 980)
    // ------------------------------------------------------------------
    const card = (x, y, w, h, code, heading, lines, accent = c.ink, bg = c.paper) => [
      rectEl(x, y, w, h, bg, c.line, 1.4),
      rectEl(x, y, w, 4, accent, 'none', 0),
      textEl(x + 14, y + 25, code, 11.5, 700, accent, 'start', mono, 0.7),
      textEl(x + 14, y + 51, heading, 18.5, 700, c.ink, 'start', sans),
      pathEl(`M${x + 14} ${y + 64}H${x + w - 14}`, c.softLine, 1.2),
      ...lines.map((line, i) =>
        textEl(
          x + 14,
          y + 88 + i * 22,
          line.text,
          line.mono ? 12.5 : 13.5,
          line.bold ? 600 : 400,
          line.color || c.body,
          'start',
          line.mono ? mono : sans,
        ),
      ),
    ]

    const l1Cards =
      lang === 'zh'
        ? [
            card(68, 174, 248, 160, '1A // COMPOSE', '编排与试听', [
              { text: '拖放量子门 · 拆门试听' },
              { text: '缺拍补全 · 逐拍声音映射' },
              { text: '1–6 轨道 · 最多 64 拍', mono: true, color: c.muted },
            ], c.hot),
            card(342, 174, 248, 160, '1B // PHYSICS', '零密钥本地核', [
              { text: '实时复振幅、相位与概率' },
              { text: '任意测量基切换与等价校验' },
              { text: '可复现种子的本地有限采样', color: c.muted },
            ], c.hot),
            card(616, 174, 248, 160, '1C // NOTEBOOK', '实验簿与离线包', [
              { text: '并排对照多次仿真与真机' },
              { text: '导出单文件离线随身 HTML' },
              { text: '保存可复算的 qits.edit.2', mono: true, color: c.muted },
            ], c.hot),
          ]
        : [
            card(68, 174, 248, 160, '1A // COMPOSE', 'Compose & Listen', [
              { text: 'Place gates & omit-gate trial' },
              { text: 'Gap puzzles & beat audio map' },
              { text: '1-6 qubits · up to 64 beats', mono: true, color: c.muted },
            ], c.hot),
            card(342, 174, 248, 160, '1B // PHYSICS', 'Zero-Key Local Core', [
              { text: 'Live amplitudes, phase & odds' },
              { text: 'Basis rotation & equivalence' },
              { text: 'Seeded local finite sampling', color: c.muted },
            ], c.hot),
            card(616, 174, 248, 160, '1C // NOTEBOOK', 'Notebook & Pocket', [
              { text: 'Diff simulator & hardware runs' },
              { text: 'Export single-file offline HTML' },
              { text: 'Save replayable qits.edit.2', mono: true, color: c.muted },
            ], c.hot),
          ]

    const l2Cards =
      lang === 'zh'
        ? [
            card(68, 476, 248, 158, '2A // DISCOVERY', '标准发现入口', [
              { text: 'AGENTS.md · llms.txt', mono: true, bold: true, color: c.blue },
              { text: 'docs/agent-reuse.md 双语指南' },
              { text: '四场景一键复制 Prompt 舱', color: c.muted },
            ], c.blue),
            card(342, 476, 248, 158, '2B // CLI & AUDIT', '离线复算工具链', [
              { text: 'scripts/isolated.sh', mono: true, bold: true, color: c.blue },
              { text: 'tools/check-report.mjs 复算' },
              { text: '13 组 Python 参考数值核验', color: c.muted },
            ], c.blue),
            card(616, 476, 248, 158, '2C // API & CORE', '本地契约与核模块', [
              { text: '/api/health · /api/compile', mono: true, bold: true, color: c.blue },
              { text: '/api/arrange · /api/prepare', mono: true, color: c.body },
              { text: 'src/composer & src/lab 复用', mono: true, color: c.muted },
            ], c.blue),
          ]
        : [
            card(68, 476, 248, 158, '2A // DISCOVERY', 'Agent Discovery', [
              { text: 'AGENTS.md · llms.txt', mono: true, bold: true, color: c.blue },
              { text: 'docs/agent-reuse.en.md guide' },
              { text: '4-scenario copyable Prompt Bay', color: c.muted },
            ], c.blue),
            card(342, 476, 248, 158, '2B // CLI & AUDIT', 'Offline Verification', [
              { text: 'scripts/isolated.sh', mono: true, bold: true, color: c.blue },
              { text: 'tools/check-report.mjs replay' },
              { text: '13 Python reference audits', color: c.muted },
            ], c.blue),
            card(616, 476, 248, 158, '2C // API & CORE', 'Local API & Modules', [
              { text: '/api/health · /api/compile', mono: true, bold: true, color: c.blue },
              { text: '/api/arrange · /api/prepare', mono: true, color: c.body },
              { text: 'Reuse src/composer & src/lab', mono: true, color: c.muted },
            ], c.blue),
          ]

    save(
      'flow',
      960,
      980,
      tr(
        'FIG. 01 · Q-ITS 系统架构与 AI-Native 复用链路',
        'FIG. 01 · Q-ITS System & AI-Native Reuse Architecture',
      ),
      tr(
        '三层纯矢量瑞士网格架构图：展示浏览器零密钥核心、AI-Native 与 Agent 复用协议层、以及经显式确认才触发的天衍量子云和大模型边界。',
        'Three-layer Swiss grid architecture diagram covering the zero-key browser core, AI-native and agent reuse layer, and explicit cloud/model boundaries.',
      ),
      [
        // Header Bar
        textEl(
          48,
          44,
          tr('FIG. 01 // Q-ITS 系统架构与复用链路', 'FIG. 01 // Q-ITS SYSTEM & REUSE ARCHITECTURE'),
          13.5,
          700,
          c.hot,
          'start',
          mono,
          1.1,
        ),
        textEl(
          48,
          80,
          tr('从逐拍编排到 Agent 复算与真机验证', 'Beat-by-Beat Circuits to Agent Audits & Hardware'),
          tr(27, 22),
          800,
          c.ink,
        ),
        textEl(912, 42, 'SPEC: Q-ITS v2.0.0', 12, 700, c.muted, 'end', mono, 0.6),
        textEl(912, 62, 'LICENSE: APACHE-2.0', 12, 600, c.muted, 'end', mono, 0.6),
        textEl(
          912,
          82,
          tr('CORE: ZERO-KEY LOCAL', 'CORE: ZERO-KEY LOCAL'),
          12,
          700,
          c.blue,
          'end',
          mono,
          0.6,
        ),
        pathEl('M48 98H912', c.line, 1.5),

        // ----------------------------------------------------------------
        // LAYER 01 · HERO FOCAL LAYER (BROWSER CORE)
        // ----------------------------------------------------------------
        rectEl(48, 118, 836, 238, c.paper, c.ink, 2.2),
        corners(48, 118, 836, 238, 15, 6, 2.8),
        badge(
          68,
          134,
          tr(308, 316),
          26,
          tr('01 // 浏览器核心 · 零密钥本地运行', '01 // BROWSER CORE · ZERO-KEY LOCAL'),
        ),
        textEl(
          864,
          152,
          tr('日常编排、试听、采样与查档案无需账号或 Key', 'Compose, sample & inspect archives offline without keys'),
          13.5,
          600,
          c.muted,
          'end',
        ),
        l1Cards,

        // ----------------------------------------------------------------
        // LAYER 02 · AI-NATIVE & AGENT REUSE PROTOCOL LAYER
        // ----------------------------------------------------------------
        rectEl(48, 420, 836, 234, c.slate, c.blue, 1.8),
        badge(
          68,
          436,
          tr(336, 336),
          26,
          tr('02 // AI-NATIVE 与 AGENT 复用协议层', '02 // AI-NATIVE & AGENT REUSE LAYER'),
          c.blueBadgeBg,
          c.blueBadgeInk,
        ),
        textEl(
          864,
          454,
          tr('Codex · Antigravity · Claude Code · 自动化脚本', 'Codex · Antigravity · Claude Code · Scripts'),
          13,
          600,
          c.blue,
          'end',
          mono,
        ),
        l2Cards,

        // ----------------------------------------------------------------
        // LAYER 03 · EXPLICIT EXTERNAL BOUNDARIES (TIANYAN & MODELS)
        // ----------------------------------------------------------------
        // 03A: Local Server + Tianyan Quantum Cloud
        rectEl(48, 726, 404, 210, c.paper, c.blue, 1.8),
        badge(
          66,
          744,
          tr(258, 280),
          26,
          tr('03A // 本地服务与天衍量子云', '03A // SERVER & TIANYAN CLOUD'),
          c.blueBadgeBg,
          c.blueBadgeInk,
        ),
        textEl(
          66,
          800,
          tr('编译复核 · 独立额度 · 显式确认提交', 'Local Compile · Quotas · Explicit Confirm'),
          tr(17.5, 14.8),
          700,
          c.ink,
        ),
        pathEl('M66 814H434', c.softLine, 1.2),
        textEl(
          66,
          842,
          tr('· Cqlib / Qiskit 本地编译复核（无需云端密钥）', '· Local Cqlib / Qiskit compile checks (no cloud key)'),
          13.5,
          400,
          c.body,
        ),
        textEl(
          66,
          868,
          tr('· 4 种云仿真（全振幅/张量/稳定子/带噪）与天衍 176', '· 4 cloud simulators + Tianyan-176 hardware'),
          13.5,
          400,
          c.body,
        ),
        textEl(
          66,
          894,
          tr('· 原始回执落盘本地私有目录，模型无法越权代提任务', '· Receipts stay local; LLMs can never submit jobs'),
          13.5,
          600,
          c.hot,
        ),
        textEl(66, 920, 'POST /api/compile  ·  /api/jobs  ·  /api/perform', 12, 600, c.muted, 'start', mono),

        // 03B: Model Assistants (Optional)
        rectEl(480, 726, 404, 210, c.paper, c.blue, 1.8),
        badge(
          498,
          744,
          tr(252, 266),
          26,
          tr('03B // 大模型编排助教（可选）', '03B // MODEL ASSISTANTS (OPT.)'),
          c.blueBadgeBg,
          c.blueBadgeInk,
        ),
        textEl(
          498,
          800,
          tr('本地规则 · 站点共享 · 自备 Key 直连', 'Local Rules · Shared Endpoint · Direct BYOK'),
          tr(17.5, 14.8),
          700,
          c.ink,
        ),
        pathEl('M498 814H866', c.softLine, 1.2),
        textEl(
          498,
          842,
          tr('· 自然语言目标改稿与双比特工坊追问引导', '· Natural-language circuit edits & lab coaching'),
          13.5,
          400,
          c.body,
        ),
        textEl(
          498,
          868,
          tr('· 每条模型建议必须经过本地物理重算与逐拍对照', '· Every proposal is re-verified locally beat-by-beat'),
          13.5,
          400,
          c.body,
        ),
        textEl(
          498,
          894,
          tr('· 自备 Key 经独立 Worker 直连，仅人工点击才应用', '· BYOK runs in isolated worker; human applies edits'),
          13.5,
          600,
          c.blue,
        ),
        textEl(498, 920, 'POST /api/arrange  ·  /api/guide  ·  BYOK Worker', 12, 600, c.muted, 'start', mono),

        // ----------------------------------------------------------------
        // ROUTING ARROWS & LABELS (HIGHEST Z-ORDER, ZERO CARD CROSSING)
        // ----------------------------------------------------------------
        // Layer 01 horizontal flow arrows
        arrow('M316 254H340', c.hot),
        arrow('M590 254H614', c.hot),

        // Layer 01 <-> Layer 02 vertical protocol arrows
        arrow('M168 356V418', c.blue),
        textEl(
          182,
          393,
          tr('导出谱面 / 归档 JSON 与测试数据', 'Export score & archive JSON'),
          13.5,
          600,
          c.blue,
        ),
        arrow('M706 420V358', c.hot),
        textEl(
          692,
          393,
          tr('离线复算核验 · 谱面回导编排台', 'Verified replay & re-import'),
          13.5,
          700,
          c.hot,
          'end',
        ),

        // Layer 02 -> Layer 03A / 03B arrows
        arrow('M248 654V724', c.hot),
        textEl(
          262,
          695,
          tr('按需本地编译 · 人工确认提交云任务', 'On-demand compile · Confirm cloud run'),
          13.5,
          700,
          c.hot,
        ),
        arrow('M640 654V724', c.blue, true),
        textEl(
          654,
          695,
          tr('站点共享模型（可选）', 'Shared model (optional)'),
          13.5,
          600,
          c.blue,
        ),

        // Right outer corridor: Browser Direct BYOK -> Model Provider (zero overlap!)
        arrow('M884 238H922V831H886', c.blue, true),
        textEl(
          937,
          534,
          tr('自备 Key 浏览器直连模型平台（不经站点）', 'Direct BYOK from browser worker'),
          12.5,
          600,
          c.blue,
          'middle',
          sans,
          0.4,
          'transform="rotate(90 937 534)"',
        ),
      ],
    )
  }
}

console.log('Generated 8 bilingual light/dark Swiss Blueprint SVGs in docs/images/')
