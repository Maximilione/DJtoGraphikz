/** What main checks and the renderer writes: the same two facts about a backup file. */
export const BACKUP_FORMAT = 'djtographikz-backup'
/** How the text of every copy begins (exportAll writes `format` first) */
export const BACKUP_HEAD = `{"format":"${BACKUP_FORMAT}",`
export const BACKUP_MAX_BYTES = 16 * 1024 * 1024
