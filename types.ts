export enum ProcessStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export interface ProcessStepInfo {
  name: string;
  status: ProcessStatus;
  details?: string;
}

export interface ValidationResult {
  is_consistent: boolean;
  feedback: string;
}

export interface CompositionPlan {
  sceneDescription: string;
  subjectArrangement: string;
  lightingStyle: string;
  cameraPerspective: string;
  overallStyle: string;
  newPersonDetails: string;
}