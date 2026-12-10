/** Message the background worker; rejects with its error message. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function send<T = any>(msg: { type: string; [k: string]: unknown }): Promise<T> {
  const res = await chrome.runtime.sendMessage(msg);
  if (res?.error) throw new Error(res.error);
  return res;
}
