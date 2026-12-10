export class JobStoppedError extends Error { constructor(){super('This saved job is no longer running. No further model phase started.');this.name='JobStoppedError';} }
export function isJobStoppedError(error:unknown):error is JobStoppedError {return error instanceof JobStoppedError||(error instanceof Error&&error.name==='JobStoppedError');}
