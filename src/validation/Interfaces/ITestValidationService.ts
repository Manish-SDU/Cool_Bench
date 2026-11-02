import type { ControllerSample } from "../Types/ControllerSample.js";
import type { TestValidationResult } from "../Types/TestValidationResult.js";

export interface ITestValidationService {
    checkReadings(readings: ControllerSample[]): TestValidationResult;
    validateNormalSuperheat(readings: ControllerSample[]): TestValidationResult;
    validateHighSuperheat(readings: ControllerSample[], baselineEndIndex?: number): TestValidationResult;
    validateDefrost(readings: ControllerSample[]): TestValidationResult;
}
