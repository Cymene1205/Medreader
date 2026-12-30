// Folder import must also work on browsers without AbortSignal.any / timeout.
export async function withRequestTimeout<T>(
  parent: AbortSignal,
  ms: number,
  load: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parent.aborted) cancel();
  parent.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, ms);
  try {
    return await load(controller.signal);
  } catch (error) {
    if (!parent.aborted && controller.signal.aborted) throw new Error("读取超时，请重试");
    throw error;
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
  }
}
