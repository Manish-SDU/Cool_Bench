import type { TestStage } from "./TestStage.js";
import type { TestValidationResult } from "./TestValidationResult.js";
import type { TestValidationCheck } from "./TestValidationCheck.js";

export type TestValidationProgress = {
    status: "RUNNING";
    stage: TestStage;
    message: string;
    checks: TestValidationCheck[];
    testStartIndex: number | null;
    baselineEndIndex: number | null;
} | {
    status: "COMPLETED";
    stage: "COMPLETE";
    result: TestValidationResult;
    testStartIndex: number | null;
    baselineEndIndex: number | null;
};
