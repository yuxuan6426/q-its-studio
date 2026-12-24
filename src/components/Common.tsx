import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowRight,
  ChartColumn,
  Check,
  ChevronRight,
  CircleHelp,
  Info,
  Table2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { labels, matchRate, percent, total, type Cells } from '../domain/physics.ts'
import { type Question } from '../domain/lesson.ts'

export function PanelHead({
  icon: Icon,
  children,
  aside,
  theme = '',
}: {
  icon: LucideIcon
  children: ReactNode
  aside?: ReactNode
  theme?: string
}) {
  return (
    <div className="panel-head">
      <h2>
        <span className={'panel-icon ' + theme}>
          <Icon size={20} strokeWidth={2.15} />
        </span>
        {children}
      </h2>
      {aside}
    </div>
  )
}
export function Chip({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  return <span className={'chip ' + kind}>{children}</span>
}
export function Tip({ children, kind = 'info' }: { children: ReactNode; kind?: string }) {
  return (
    <div className={'tip ' + kind}>
      {kind === 'ok' ? <Check size={17} /> : <Info size={17} />}
      <div>{children}</div>
    </div>
  )
}
export function SmallLink({
  children,
  action,
  icon: Icon = ChevronRight,
}: {
  children: ReactNode
  action: () => void
  icon?: LucideIcon
}) {
  return (
    <button type="button" className="text-link" onClick={action}>
      {children}
      <Icon size={16} />
    </button>
  )
}
export function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId()
  useEffect(() => {
    const d = ref.current!,
      last = document.activeElement as HTMLElement
    d.showModal()
    const head = d.querySelector<HTMLElement>('.modal-top')!
    const measure = () => d.style.setProperty('--dialog-head', head.offsetHeight + 9 + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(head)
    return () => {
      observer.disconnect()
      d.close()
      if (last?.isConnected) last.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={'modal' + (wide ? ' wide' : '')}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current!.getBoundingClientRect()
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
            onClose()
        }
      }}
    >
      <div className="modal-top">
        <h2 id={id}>{title}</h2>
        <button className="icon-btn" aria-label="关闭" onClick={onClose}>
          <X size={21} />
        </button>
      </div>
      <div className="modal-body" tabIndex={0}>
        {children}
      </div>
    </dialog>
  )
}
export type Choose = (key: string, value: string) => void
export function Options({
  field,
  value,
  choose,
  compact = false,
  hideTitle = false,
  disabled = false,
}: {
  field: Question
  value?: string
  choose: Choose
  compact?: boolean
  hideTitle?: boolean
  disabled?: boolean
}) {
  const id = useId()
  return (
    <fieldset
      className={'options' + (compact ? ' compact' : '')}
      disabled={disabled}
      data-key={field.key}
    >
      <legend className={hideTitle ? 'sr-only' : ''}>{field.title}</legend>
      <div className="picks">
        {field.options.map(([code, label]) => (
          <label key={code} className={value === code ? 'selected' : ''}>
            <input
              name={id}
              type="radio"
              value={code}
              checked={value === code}
              onChange={() => choose(field.key, code)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
export function Forward({
  label,
  enabled,
  onClick,
  disabledHint,
  icon: Icon = ArrowRight,
}: {
  label: string
  enabled: boolean
  onClick: () => void
  disabledHint?: string
  icon?: LucideIcon
}) {
  const id = useId()
  return (
    <div className="forward">
      {!enabled && disabledHint && (
        <p id={id} className="require">
          {disabledHint}
        </p>
      )}
      <button
        className="primary wide-btn"
        type="button"
        onClick={onClick}
        disabled={!enabled}
        aria-describedby={!enabled && disabledHint ? id : undefined}
      >
        {label}
        <Icon size={18} />
      </button>
    </div>
  )
}
export type Series = { name: string; counts: Cells; color?: string }
export function CountTable({
  series,
  showRate = false,
  caption = '测量结果计数',
}: {
  series: Series[]
  showRate?: boolean
  caption?: string
}) {
  return (
    <div className="data-scroll">
      <table className="data-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">组别</th>
            {labels.map((key) => (
              <th scope="col" key={key}>
                {key}
              </th>
            ))}
            <th scope="col">合计</th>
            {showRate && <th scope="col">同值率</th>}
          </tr>
        </thead>
        <tbody>
          {series.map(({ name, counts }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {counts.map((n, i) => (
                <td key={i}>{n}</td>
              ))}
              <td>{total(counts)}</td>
              {showRate && <td>{percent(matchRate(counts))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Counts({
  series,
  title,
  tag,
  footer,
  hardware = false,
  flip = false,
}: {
  series: Series[]
  title: string
  tag: ReactNode
  footer: ReactNode
  hardware?: boolean
  flip?: boolean
}) {
  const [table, setTable] = useState(false)
  const high = hardware ? 120 : 80
  return (
    <section className="panel plot-panel">
      <PanelHead
        icon={ChartColumn}
        aside={
          <div className="view-controls" role="group" aria-label="数据显示方式">
            <button
              type="button"
              title="柱状图"
              aria-label="柱状图"
              aria-pressed={!table}
              onClick={() => setTable(false)}
            >
              <ChartColumn size={17} />
            </button>
            <button
              type="button"
              title="数据表"
              aria-label="数据表"
              aria-pressed={table}
              onClick={() => setTable(true)}
            >
              <Table2 size={17} />
            </button>
          </div>
        }
      >
        {title}
      </PanelHead>
      <div className="source-row">{tag}</div>
      <div className={'plot-area' + (table ? ' table-only' : '')}>
        {table ? (
          <CountTable series={series} showRate />
        ) : (
          <>
            <div className="plot-key">
              <span>出现次数</span>
              <div className="series">
                {series.map((s, i) => (
                  <span key={s.name}>
                    <i className={'swatch ' + (s.color ?? 'c' + i)} />
                    {s.name}
                  </span>
                ))}
              </div>
            </div>
            <div
              role="img"
              className="histogram"
              aria-label={series
                .map((s) => s.name + '按 00、01、10、11 排列分别为 ' + s.counts.join('、') + ' 次')
                .join('。')}
            >
              {[4, 3, 2, 1, 0].map((x) => (
                <div
                  className={'rule' + (x === 0 ? ' zero' : '')}
                  key={x}
                  style={{ bottom: x * 25 + '%' }}
                >
                  <span>{(x * high) / 4}</span>
                </div>
              ))}
              {labels.map((key, k) => (
                <div className={'cluster' + (flip && (k === 1 || k === 2) ? ' exchanged' : '')} key={key}>
                  <span className="category">{key}</span>
                  {series.map(({ counts, color, name }, n) => (
                    <div
                      key={name}
                      className={'bar ' + (color ?? 'c' + n) + (counts[k] === 0 ? ' empty' : '')}
                      style={{ '--ratio': Math.min(1, counts[k] / high) } as CSSProperties}
                      title={name + ' · ' + key + ' · ' + counts[k] + ' 次'}
                    >
                      <span className="bar-fill" aria-hidden="true" />
                      <span className="bar-cap">
                        <b>{counts[k]}</b>
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="plot-footer">{footer}</div>
    </section>
  )
}
export function Explain({ children, label = '如何读图' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="text-link muted" onClick={() => setOpen(true)}>
        <CircleHelp size={16} />
        {label}
      </button>
      {open && (
        <Dialog title={label} onClose={() => setOpen(false)}>
          {children}
        </Dialog>
      )}
    </>
  )
}
