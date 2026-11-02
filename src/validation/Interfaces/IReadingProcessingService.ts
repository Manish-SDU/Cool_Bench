import type { ControllerSample } from "../Types/ControllerSample.js";

export interface IReadingProcessingService {
    process(
        reading: unknown,
        recordedAtMilliseconds?: number
    ): ControllerSample;
}
