// The scripts of `npm run task` with their types, for tests/machine-tasks.test.ts and tests/run-task.test.ts.
import { fileURLToPath, pathToFileURL } from "node:url";

export const script = (name: string): string => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
export const GIB = 1024 ** 3;
export const NOW = Date.UTC(2026, 11, 27, 12);

export type Priority = "high" | "normal" | "low";
export interface Task {
  id: string;
  pid: number;
  script: string;
  priority: Priority;
  since: number;
  coresWanted: number;
  memoryBytes: number;
  seconds: number | null;
  cores: number | null;
  child: number | null;
  startedAt: number | null;
  coresUsed: number;
  memoryUsed: number;
  seen?: number;
}
export interface Run {
  cores: number;
  coresUsed: number;
  memoryPeak: number;
  seconds: number;
}
export interface Machine {
  coresAllowed: number;
  coresOthers: number;
  freeBytes: number;
  keepBytes: number;
}
export interface Tasks {
  SCRIPTS: Record<string, { cores: number; memoryBytes: number }>;
  estimate(script: string, runs: Run[], coresAllowed: number): Pick<Task, "coresWanted" | "memoryBytes" | "seconds">;
  place(tasks: Task[], machine: Machine, now: number): Map<string, number>;
  readTasks(folder: string, options?: { clean?: boolean }): Task[];
  writeTask(folder: string, task: Task): void;
  removeTask(folder: string, id: string): void;
  withLock(folder: string, work: () => void): boolean;
  dropLock(folder: string, owner: string): void;
  readRuns(folder: string, call: string): Run[];
  saveRun(folder: string, call: string, run: Run): void;
  describeTasks(tasks: Task[], now: number): string[];
}
export interface Process {
  pid: string;
  parent: string;
  group: string | null;
  session: string | null;
  began: number | null;
  dead: boolean;
  name: string;
  memoryBytes: number;
  cores: number;
  seconds: number | null;
  ended: number | null;
}
export type Used = Map<string, { seconds: number; ended: number; session: string }>;
export interface Runner {
  parseTask(args: string[]): { priority: Priority; script: string; args: string[] } | undefined;
  processList(output: string, used: Used): Process[];
  windowsProcessList(output: string): Process[];
  familyOf(processes: Process[], root: number): Process[];
  membersOf(processes: Process[], root: number | null, earlier: Process[]): Process[];
  coresOf(root: number, before: Process[], after: Process[], seconds: number): number;
  coresOfOthers(cpu: number | null, coresAllowed: number, tasks: Task[], before: Process[], after: Process[], seconds: number): number;
  chainTo(processes: Process[], pid: number): string[];
  isWhole(processes: Process[], chain: string[]): boolean;
  runOf(cores: number, samples: { cores: number; memoryBytes: number }[], average: number, seconds: number): Run;
}
export const { SCRIPTS, estimate, place, readTasks, writeTask, removeTask, withLock, dropLock, readRuns, saveRun, describeTasks } = (await import(pathToFileURL(script("machine-tasks.mjs")).href)) as Tasks;
export const { parseTask, processList, windowsProcessList, familyOf, membersOf, coresOf, coresOfOthers, chainTo, isWhole, runOf } = (await import(pathToFileURL(script("run-task.mjs")).href)) as Runner;

export const waiting = (id: string, change: Partial<Task> = {}): Task => ({
  id,
  pid: process.pid,
  script: "test",
  priority: "normal",
  since: NOW - 1000,
  coresWanted: 4,
  memoryBytes: 2.5 * GIB,
  seconds: null,
  cores: null,
  child: null,
  startedAt: null,
  coresUsed: 0,
  memoryUsed: 0,
  ...change,
});
export const running = (id: string, cores: number, change: Partial<Task> = {}): Task => waiting(id, { cores, startedAt: NOW - 500, ...change });
