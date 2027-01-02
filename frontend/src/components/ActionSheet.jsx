import Sheet from './Sheet'
import Icon from './Icon'
import { useT } from '../i18n.jsx'

/** A list of things to do, in large rows. groups: [[{ label, icon, act, danger, disabled }]] */
export default function ActionSheet({ title, groups, onClose }) {
  const t = useT()
  return (
    <Sheet title={title} done={t.mobile.cancel} onClose={onClose}>
      {groups.filter(g => g.length).map((group, i) => <div className="rows" key={i}>
        {group.map(({ label, icon, act, danger, disabled }) => <button key={label} type="button" disabled={disabled} className={danger ? 'danger' : undefined}
          onClick={() => { onClose(); act() }}>{icon && <Icon name={icon}/>}<span>{label}</span></button>)}
      </div>)}
    </Sheet>
  )
}
