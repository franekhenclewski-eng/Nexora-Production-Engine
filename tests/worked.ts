/**
 * The time that the processor has worked for this thread, in milliseconds. For the tests of how long planning takes: it
 * runs in one thread and never waits, so a busy machine takes longer by the clock, and nothing else counts here.
 */
export function worked(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
