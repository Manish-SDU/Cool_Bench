import type { ControllerSample } from "../Types/ControllerSample.js";
import type { TestValidationProgress } from "../Types/TestValidationProgress.js";
import type { TestValidationResult } from "../Types/TestValidationResult.js";

export interface ITestProgressService {
    addReading(reading: ControllerSample, now?: number): TestValidationProgress;
    tick(now?: number): TestValidationProgress;
    cancel(): TestValidationProgress;
    confirmManualReset(now: number): void;
    finish(result: TestValidationResult): TestValidationProgress;
    getProgress(): TestValidationProgress;
    getReadings(): ControllerSample[];
}
