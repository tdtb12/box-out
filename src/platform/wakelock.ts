/** Hold a screen wake lock while `work` runs, so a long scan is not paused by sleep. The lock
 * is dropped by the browser when the tab is hidden and re-taken when it is shown again. */
export async function withWakeLock<T>(work: () => Promise<T>): Promise<T> {
  let lock: WakeLockSentinel | null = null;
  const take = async () => {
    try {
      if (document.visibilityState === "visible" && "wakeLock" in navigator) lock = await navigator.wakeLock.request("screen");
    } catch {
      lock = null; // denied (battery saver, policy): the job still runs
    }
  };
  const onVisible = () => void (document.visibilityState === "visible" && take());
  await take();
  document.addEventListener("visibilitychange", onVisible);
  try {
    return await work();
  } finally {
    document.removeEventListener("visibilitychange", onVisible);
    await (lock as WakeLockSentinel | null)?.release().catch(() => {});
  }
}
