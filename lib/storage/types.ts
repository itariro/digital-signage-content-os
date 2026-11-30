export type GcTier = 1 | 2
export type GcProvider = 'native' | 'bleachbit'
export type StorageRootName = 'app' | 'updates' | 'data' | 'trash' | 'bleachbit'

export interface RootUsage {
  root: StorageRootName
  path: string
  bytes: number
  files: number
}

export interface BleachBitStatus {
  available: boolean
  cleaners: string[]
  missingCleaners: string[]
}

export interface RuntimeUsage {
  path: string
  bytes: number
  files: number
  excludedBytes: number
}

export interface StorageReport {
  generatedAt: string
  freeBytes: number
  totalBytes: number
  targetBytes: number
  roots: RootUsage[]
  runtime: RuntimeUsage
  bleachbit: BleachBitStatus
  trash: string[]
}

export interface GcCandidate {
  path: string
  root: StorageRootName
  bytes: number
  tier: GcTier
  reason: string
  ageDays: number
  provider: GcProvider
  cleanerId?: string
  mtimeMs?: number
}

export interface GcPlan {
  generatedAt: string
  candidates: GcCandidate[]
  projectedBytes: number
  projectedBytesAreEstimate: boolean
  missingCleaners: string[]
  failures: GcFailure[]
  targetBytes: number
  freeBytes: number
}

export interface GcFailure {
  path: string
  reason: string
}

export interface GcResult {
  removedBytes: number
  removed: GcCandidate[]
  skipped: GcFailure[]
  failures: GcFailure[]
  bleachbitCleaners: string[]
  freeBytesBefore: number
  freeBytesAfter: number
  exitCode: 0 | 3
}
