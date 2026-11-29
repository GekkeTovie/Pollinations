export type BuildTransition = {
  currentVersion: string | null
  currentBuildSha: string | null
  previousVersion: string | null
  previousBuildSha: string | null
}
export function readBuildSha(file: string): string | null
export function readTransition(file: string): Partial<BuildTransition>
export function recordTransition(file: string, version: string, sha: string | null): BuildTransition
