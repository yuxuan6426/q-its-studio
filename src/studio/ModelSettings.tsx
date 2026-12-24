import { useState, useEffect, useRef } from 'react'
import { Check, ChevronDown, KeyRound, LoaderCircle, RefreshCw } from 'lucide-react'
import { Dialog } from '../components/Common.tsx'
import {
  chooseModel,
  personalRequest,
  useModel,
  resumePersonal,
  changePersonalModel,
} from '../ai/session.ts'
import { apiBase, validKey, validModel } from '../ai/provider.ts'
import type { Capabilities } from '../lab/runs.ts'
import '../assets/models.css'

export function ModelSettings({ site, close }: { site: Capabilities; close: () => void }) {
  const current = useModel()
  const [mode, setMode] = useState(current.expired ? 'personal' : current.mode)
  const [reuse, reuseKey] = useState(current.mode === 'personal')
  const [raw, url] = useState(''),
    [key, setKey] = useState(''),
    [model, pick] = useState(current.model ?? '')
  const [models, list] = useState<string[]>([]),
    [message, tell] = useState(''),
    [busy, spin] = useState(false)
  const active = useRef<AbortController | null>(null)
  const base = apiBase(raw)
  const destination = reuse ? current.origin : base ? new URL(base).origin : ''
  const valid = reuse || !!(base && destination !== location.origin && validKey(key.trim()))
  const usable =
    mode === 'shared' ? site.model : mode === 'personal' ? valid && validModel(model.trim()) : true
  const matching = models.filter((m) => m.toLowerCase().includes(model.toLowerCase().trim()))
  const selected = models.includes(model)
  const canUse =
    usable &&
    !busy &&
    (current.expired ||
      current.mode !== mode ||
      (mode === 'personal' && (!reuse || model !== current.model)))
  function clear() {
    active.current?.abort()
    active.current = null
    spin(false)
    setKey('')
    pick('')
    list([])
    tell('')
  }
  useEffect(() => {
    const discard = () => {
      clear()
      url('')
      reuseKey(false)
    }
    window.addEventListener('pagehide', discard)
    return () => {
      active.current?.abort()
      window.removeEventListener('pagehide', discard)
    }
  }, [])
  async function discover() {
    if (!valid || busy) return
    const control = new AbortController()
    active.current = control
    spin(true)
    tell('')
    const signal = AbortSignal.any([control.signal, AbortSignal.timeout(12500)])
    try {
      const result = reuse
        ? await resumePersonal(signal)
        : await personalRequest({ access: { base: base!, key: key.trim() } }, signal)
      if (control.signal.aborted) return
      const options = result.models ?? []
      list(options)
      if (!reuse) pick('')
      tell(
        options.length
          ? '已找到 ' + options.length + ' 个模型，请选择支持对话的模型。'
          : result.error || '读取超时，请重试。',
      )
    } catch {
      if (!control.signal.aborted) tell('直连失败，请检查浏览器与网络。')
    } finally {
      if (!control.signal.aborted) spin(false)
    }
  }
  function confirm() {
    if (!canUse) return
    if (mode !== 'personal') chooseModel(mode)
    else if (reuse) changePersonalModel(model.trim())
    else if (base) chooseModel({ base, key: key.trim(), model: model.trim() })
    clear()
    close()
  }
  return (
    <Dialog title="模型设置" onClose={close}>
      <div className="s-stack model-options">
        <div className="model-switch" role="group" aria-label="模型来源">
          {(
            [
              ['shared', '站点共享'],
              ['personal', '自备 Key'],
              ['local', '仅本地'],
            ] as const
          ).map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={mode === id}
              onClick={() => {
                if (id === mode) return
                clear()
                url('')
                reuseKey(current.mode === 'personal')
                pick(current.model ?? '')
                setMode(id)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {mode === 'shared' ? (
          <div className="s-stack compact">
            <b>
              {site.public && site.shared
                ? '今日可用 ' + site.modelLeft + ' 次共享对话'
                : site.model
                  ? '大模型开放平台已配置'
                  : '共享模型暂不可用'}
            </b>
            <p>
              用站点提供的额度提问或调优。
              {site.public ? '每次向平台发起请求即占用一次，额度按北京时间零点更新。' : ''}
              未获得合格建议时，助教会保留本地推演。
            </p>
          </div>
        ) : mode === 'local' ? (
          <div className="s-stack compact">
            <b>只用本地规则回答</b>
            <p>使用预设目标、等价优化和实验提示，助教不会向大模型发送问题。天衍提交仍需你单独确认。</p>
          </div>
        ) : (
          <div className="s-stack model-fields">
            {current.expired && (
              <p role="status">页面已重新加载，上次的 Key 已清除。当前仅用本地规则。</p>
            )}
            {reuse ? (
              <div className="s-between wrap">
                <b>已连接 {current.origin}</b>
                <button
                  className="s-link"
                  onClick={() => {
                    clear()
                    reuseKey(false)
                  }}
                >
                  更换地址或 Key
                </button>
              </div>
            ) : (
              <>
                <label>
                  API 地址
                  <input
                    autoComplete="off"
                    type="url"
                    placeholder="https://api.example.com/v1"
                    spellCheck={false}
                    maxLength={512}
                    value={raw}
                    onChange={(e) => {
                      url(e.target.value)
                      clear()
                    }}
                  />
                </label>
                {raw && (!base || destination === location.origin) ? (
                  <small role="alert">请使用外部 HTTPS 域名，去掉登录信息、查询参数和锚点。</small>
                ) : (
                  <small>
                    支持兼容 OpenAI 的 Chat Completions 接口。
                    {base ? '请求发往 ' + base : '可粘贴基础地址或完整对话地址。'}
                  </small>
                )}
                <label>
                  API Key
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={key}
                    maxLength={2048}
                    placeholder="只在当前页面使用"
                    onChange={(e) => {
                      clear()
                      setKey(e.target.value)
                    }}
                  />
                </label>
              </>
            )}
            <div className="s-between wrap">
              <button className="s-button" disabled={!valid || busy} onClick={discover}>
                {busy ? (
                  <LoaderCircle className="spinner" size={15} />
                ) : models.length ? (
                  <RefreshCw size={15} />
                ) : (
                  <KeyRound size={15} />
                )}
                {busy ? '正在连接…' : models.length ? '重新读取模型' : '连接并读取模型'}
              </button>
              <small>浏览器直连 · 需要平台支持 CORS</small>
            </div>
            {message && (
              <small role="status" className={models.length ? '' : 'model-alert'}>
                {message}
              </small>
            )}
            <label>
              模型 ID
              <input
                value={model}
                onChange={(e) => pick(e.target.value)}
                spellCheck={false}
                maxLength={192}
                autoComplete="off"
                placeholder={models.length ? '输入关键词筛选，也可手填 ID' : '可手动填写模型 ID'}
              />
            </label>
            {models.length > 0 && (
              <div className="model-list" role="group" aria-label="可选模型">
                {(selected ? models : matching).slice(0, 80).map((m) => (
                  <button type="button" key={m} aria-pressed={model === m} onClick={() => pick(m)}>
                    <span>{m}</span>
                    {model === m && <Check size={15} />}
                  </button>
                ))}
                {!matching.length && <small>未找到匹配项，可直接使用手填的 ID。</small>}
                {(selected ? models : matching).length > 80 && (
                  <small>显示前 80 项，输入关键词可继续筛选。</small>
                )}
              </div>
            )}
            <small>
              只向选定的平台发送
              Key，按该平台规则计费。刷新或离开页面即清除。线路由浏览器编译。直连失败时只用本地规则，不动用共享额度。
            </small>
          </div>
        )}
        <div className="model-note">
          {mode !== 'local' && (
            <small>助教会发送当前问题、最多三条相关提问和实验上下文。请勿输入个人信息。</small>
          )}
          <small>切换会清空助教对话和未采用的草稿，保留谱面与实验记录。</small>
        </div>
        <div className="s-between wrap">
          <button className="s-button" onClick={close}>
            取消
          </button>
          {current.mode === 'personal' && (
            <button
              className="s-link"
              onClick={() => {
                clear()
                chooseModel('local')
                close()
              }}
            >
              清除 Key
            </button>
          )}
          <button className="s-primary" disabled={!canUse} onClick={confirm}>
            {mode === 'personal' ? '使用此模型' : mode === 'local' ? '切到本地' : '使用共享模型'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
export function ModelChip({ site, live, open }: { site: Capabilities; live: boolean; open: () => void }) {
  const choice = useModel()
  const label = choice.expired
    ? '重新连接'
    : choice.mode === 'personal'
      ? '自备模型'
      : live
        ? site.public
          ? '共享模型'
          : '大模型已接入'
        : '本地辅助'
  return (
    <button
      type="button"
      className={'copilot-mode-pill' + (live ? ' is-live' : '')}
      aria-label={'模型设置，' + label}
      title="切换模型来源"
      onClick={open}
    >
      <i aria-hidden="true" />
      {label}
      <ChevronDown size={12} />
    </button>
  )
}
