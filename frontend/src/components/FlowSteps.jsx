import { useT } from '../i18n.jsx'
import Icon from './Icon'

const STEPS = ['photos', 'style', 'edit', 'review']

/** Where the person is in the book workflow. Steps with a handler can be revisited. */
export default function FlowSteps({ current, onStep = {} }) {
  const t = useT().flow
  const at = STEPS.indexOf(current)
  return (
    <ol className="flow-steps" aria-label={t.label}>
      {STEPS.map((step, i) => {
        const go = i !== at && onStep[step]
        const body = <><span className="flow-dot">{i < at ? <Icon name="check" size={12}/> : i + 1}</span>{t[step]}</>
        return (
          <li key={step} className={i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>
            {go ? <button type="button" onClick={go}>{body}</button> : <span>{body}</span>}
          </li>
        )
      })}
    </ol>
  )
}
