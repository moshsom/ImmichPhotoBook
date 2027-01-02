// Stroke icons drawn on a 20px grid. Decorative: the control carries the label.
const PATHS = {
  menu: 'M3 6h14M3 10h14M3 14h14',
  close: 'M5 5l10 10M15 5L5 15',
  check: 'M4 10.5l4 4 8-9',
  left: 'M12.5 4.5L7 10l5.5 5.5',
  right: 'M7.5 4.5L13 10l-5.5 5.5',
  down: 'M5 7.5l5 5 5-5',
  undo: 'M7 4L3.5 7.5 7 11M4 7.5h7.5a4.5 4.5 0 010 9H8',
  redo: 'M13 4l3.5 3.5L13 11M16 7.5H8.5a4.5 4.5 0 000 9H12',
  design: 'M10 3v4M10 13v4M3 10h4M13 10h4M5.5 5.5L7.5 7.5M12.5 12.5l2 2M14.5 5.5l-2 2M7.5 12.5l-2 2',
  refresh: 'M16 5v4h-4M4 15v-4h4M15.5 9A6 6 0 005 6.5L4 8M4.5 11A6 6 0 0015 13.5l1-1.5',
  save: 'M4 4h9l3 3v9H4zM7 4v4h5V4M7 16v-4h6v4',
  folder: 'M3 5.5h5l1.5 2H17V16H3z',
  pages: 'M4 3h8v11H4zM8 17h8V6',
  photos: 'M3 4h14v12H3zM3 13l4-4 3.5 3.5L13 10l4 4M13 7.5h.01',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
  trash: 'M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6',
  lock: 'M5 9h10v8H5zM7 9V6.5a3 3 0 016 0V9',
  unlock: 'M5 9h10v8H5zM7 9V6.5a3 3 0 015.8-1',
  single: 'M6 3h8v14H6z',
  spread: 'M2.5 4.5h7.5v11H2.5zM10 4.5h7.5v11H10z',
  settings: 'M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4',
  look: 'M10 3a7 7 0 100 14c1.6 0 1.8-1 1.3-2-.6-1.300.3-2.500 1.700-2.500H15a2 2 0 002-2C17 6.500 14 3 10 3zM6.500 9h.01M9 6.200h.01M12.800 6.800h.01',
  layout: 'M3 3h14v14H3zM3 11h14M10 11v6',
  text: 'M4 5V4h12v1M10 4v12M7.500 16h5',
  date: 'M3 5h14v12H3zM3 9h14M7 3v4M13 3v4',
  shuffle: 'M3 6h3c4 0 4 8 8 8h3M14.500 11.500L17 14l-2.500 2.500M3 14h3c1.500 0 2.400-1 3-2.200M11 8.200c.6-1.200 1.500-2.200 3-2.200h3M14.500 3.500L17 6l-2.500 2.500',
  download: 'M10 3v9M6 8.500l4 4 4-4M4 16.500h12',
  hide: 'M3 10s2.5-5 7-5c1 0 2 .3 2.800.7M17 10s-2.500 5-7 5c-1 0-2-.3-2.800-.7M15.500 4.500l-11 11M8 10a2 2 0 012-2M12 10a2 2 0 01-2 2',
  search: 'M9 3.5a5.5 5.5 0 110 11 5.5 5.5 0 010-11zM13 13l4 4',
}

export default function Icon({ name, size = 18 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]}/>
    </svg>
  )
}
