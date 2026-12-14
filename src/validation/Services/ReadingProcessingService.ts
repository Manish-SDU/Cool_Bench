import { allowedQualities, allowedStates, booleanFields, numericalFields } from "../Constants/ReadingValidationConstants.js";
import type { IReadingProcessingService } from "../Interfaces/IReadingProcessingService.js";
import type { ControllerSample } from "../Types/ControllerSample.js";
import type { RawReading } from "../Types/RawReading.js";

export class ReadingProcessingService implements IReadingProcessingService {
    process(
        reading: unknown,
        recordedAtMilliseconds = Date.now()
    ): ControllerSample {
        const sample: ControllerSample = {
            T_SUCTION: null,
            P_EVAP: null,
            T_SAT: null,
            SH: null,
            VALVE_CMD: null,
            STATE: null,
            DEFROST_REQUEST: null,
            FAULT_REQUEST: null,
            SENSOR_VALID: null,
            ALARM_ACTIVE: null,
            SMV_POS: null,
            SMV_ENABLED: null,
            SMV_CONFIG_ERROR: null,
            PHYSICAL_SENSOR_VALID: null,
            SIMULATION_MODE: null,
            APP_VERSION: null,
            transport_quality: null,
            receivedAtMilliseconds: null,
            recordedAtMilliseconds: null,
            readingValidationResult: {
                valid: false,
                errors: [],
            },
        };

        const errors = sample.readingValidationResult.errors;

        if (typeof reading !== "object" || reading === null || Array.isArray(reading)) {
            errors.push("Reading must be a non-null object and cannot be an array.");
            return sample;
        }

        const values: RawReading = { ...reading as RawReading };
        const isDefrost = values.STATE === "DEFROST";
        for (const field of ["DEFROST_ACTIVE", "RESET_REQUEST"] as const) {
            if (values[field] !== undefined) {
                if (values[field] !== null && typeof values[field] !== "boolean") errors.push(`${field} must be true, false or null.`);
                else sample[field] = values[field];
            }
        }
        if (values.HEARTBEAT !== undefined) {
            const heartbeat = values.HEARTBEAT;
            if (heartbeat !== null && (typeof heartbeat !== "number" || !Number.isInteger(heartbeat) || heartbeat < 0 || heartbeat > 65535)) {
                errors.push("HEARTBEAT must be a 16-bit unsigned counter or null.");
            } else sample.HEARTBEAT = heartbeat;
        }

        if (Object.hasOwn(values, "sample_received_at")) {
            const timestamp = values.sample_received_at;
            const hasTimezone = typeof timestamp === "string" && /(Z|[+-]\d{2}:\d{2})$/.test(timestamp);
            values.receivedAtMilliseconds = hasTimezone ? Date.parse(timestamp) : NaN;
            values.recordedAtMilliseconds = recordedAtMilliseconds;
        }

        for (const field of numericalFields) {
            if (!Object.hasOwn(values, field)) {
                errors.push(`${field} is required.`);
                continue;
            }

            const value = values[field];
            if (value === null && (
                field === "SMV_POS" ||
                (isDefrost && (field === "T_SAT" || field === "SH"))
            )) {
                sample[field] = null;
                continue;
            }
            if (typeof value !== "number" || !Number.isFinite(value)) {
                errors.push(`${field} must be a finite number.`);
                continue;
            }

            sample[field] = value;
        }

        if (!Object.hasOwn(values, "STATE")) {
            errors.push("STATE is required.");
        } else {
            const state = allowedStates.find(allowedState => allowedState === values.STATE);

            if (state === undefined) {
                errors.push(`STATE must be one of: ${allowedStates.join(", ")}.`);
            } else {
                sample.STATE = state;
            }
        }

        for (const field of booleanFields) {
            if (!Object.hasOwn(values, field)) {
                errors.push(`${field} is required.`);
            } else if (values[field] === null && (
                field === "SMV_ENABLED" ||
                field === "SMV_CONFIG_ERROR" ||
                field === "PHYSICAL_SENSOR_VALID" ||
                field === "SIMULATION_MODE"
            )) {
                sample[field] = null;
            } else if (typeof values[field] !== "boolean") {
                errors.push(`${field} must be true or false.`);
            } else {
                sample[field] = values[field];
            }
        }

        if (!Object.hasOwn(values, "transport_quality")) {
            errors.push("transport_quality is required.");
        } else {
            const quality = allowedQualities.find(allowedQuality => allowedQuality === values.transport_quality);
            if (quality === undefined) {
                errors.push(`transport_quality must be one of: ${allowedQualities.join(", ")}.`);
            } else {
                sample.transport_quality = quality;
            }
        }

        if (!Object.hasOwn(values, "APP_VERSION")) {
            errors.push("APP_VERSION is required.");
        } else if (typeof values.APP_VERSION !== "string" || !values.APP_VERSION.trim()) {
            errors.push("APP_VERSION must be a non-empty string.");
        } else {
            sample.APP_VERSION = values.APP_VERSION.trim();
        }

        sample.readingValidationResult.valid = errors.length === 0;

        return sample;
    }
}
