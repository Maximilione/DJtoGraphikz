/** Which text of the notice was accepted. Pure, so check-help.mjs can walk the rule. */
export const FLASH_NOTICE_KEY = 'djtographikz-avviso-lampi'
/** Bump it when the text changes enough to be read again */
export const FLASH_NOTICE_VERSION = '1'

/** Never under the self-test, nor after a crash: that reload happens mid-show. */
export const flashNoticeDue = (accepted: string | null, selfTest: boolean, resumed: boolean): boolean =>
  !selfTest && !resumed && accepted !== FLASH_NOTICE_VERSION
