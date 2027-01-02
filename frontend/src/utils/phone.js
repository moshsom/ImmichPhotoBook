import { useSyncExternalStore } from 'react'

// One rule for "this is a phone", shared by the components and (through the class on <html>) the styles.
// The second half keeps a phone held sideways in the phone layout.
const media = window.matchMedia('(max-width: 860px), (max-height: 500px) and (pointer: coarse)')
const mark = () => document.documentElement.classList.toggle('phone', media.matches)
mark()
media.addEventListener('change', mark)

export const isPhone = () => media.matches
const subscribe = tell => { media.addEventListener('change', tell); return () => media.removeEventListener('change', tell) }
export const usePhone = () => useSyncExternalStore(subscribe, isPhone)
