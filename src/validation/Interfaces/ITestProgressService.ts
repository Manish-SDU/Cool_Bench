import type { ControllerSample } from "../Types/ControllerSample.js";
import type { TestValidationProgress } from "../Types/TestValidationProgress.js";
import type { TestValidationResult } from "../Types/TestValidationResult.js";

export interface ITestProgressService {
    addReading(reading: ControllerSample, now?: number): TestValidationProgress;
    observeTelemetryLoss(lastFreshReceivedAtMilliseconds: number, now?: number): TestValidationProgress;
    tick(now?: number): TestValidationProgress;
    cancel(): TestValidationProgress;
    finish(result: TestValidationResult): TestValidationProgress;
    getProgress(): TestValidationProgress;
    getReadings(): ControllerSample[];
}
