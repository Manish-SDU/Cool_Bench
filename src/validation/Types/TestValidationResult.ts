import type { TestVerdict } from "./TestVerdict.js";
import type { TestValidationCheck } from "./TestValidationCheck.js";

export type TestValidationResult = {
    verdict: TestVerdict;
    reasons: string[];
    checks: TestValidationCheck[];
};
