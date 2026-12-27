/** An open setting puts its words above its controls on a phone, and beside them where both fit. */
export const settingColumns =
  'grid grid-cols-[minmax(0,1fr)] gap-3 @min-[34rem]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] @min-[34rem]:gap-5';
/** `.setting-form` starts the controls level with the setting's title. Its first child holds the words, its last the controls. */
export const settingForm = `setting-form mb-[var(--touch-field-scroll-room,0px)] ${settingColumns}`;
export const settingControls = 'grid grid-cols-[minmax(0,1fr)] content-start gap-4';
export const settingActions = 'scroll-mb-[calc(var(--workspace-action-rail-base,0rem)+1.5rem)]';
