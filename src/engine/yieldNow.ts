/**
 * A real yield to the event loop between slices of a long job. `setTimeout(0)`
 * is clamped to 4 ms and more once nested, and the callers run dozens in a row.
 */
export const yieldNow = () => new Promise<void>(resolve => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.close(); resolve() }
  port2.postMessage(0)
})
