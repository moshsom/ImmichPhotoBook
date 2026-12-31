// The editor reads its working draft from sessionStorage. Every way into the
// editor goes through here, so a draft can never keep another project's id
// (auto-save would then overwrite that project).
const KEYS = { layout: 'photobook_layout', crops: 'photobook_transforms', id: 'photobook_project_id', name: 'photobook_project_name' }

export function startDraft(layout, transforms = {}, project = null, storage = globalThis.sessionStorage) {
  storage.setItem(KEYS.layout, JSON.stringify(layout))
  if (Object.keys(transforms || {}).length) storage.setItem(KEYS.crops, JSON.stringify(transforms))
  else storage.removeItem(KEYS.crops)
  if (project?.id) {
    storage.setItem(KEYS.id, project.id)
    storage.setItem(KEYS.name, project.name || '')
  } else {
    storage.removeItem(KEYS.id)
    storage.removeItem(KEYS.name)
  }
}

export function openSavedBook(id, data, storage) {
  startDraft({
    album: data.album, profile: data.profile, pages: data.pages,
    locations: data.locations || [], page_logs: data.page_logs || [],
  }, data.photo_transforms, { id, name: data.name }, storage)
}

export const hasDraft = () => !!sessionStorage.getItem(KEYS.layout)
