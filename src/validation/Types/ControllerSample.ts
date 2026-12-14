import type { ControllerState } from "./ControllerState.js";
import type { Quality } from "./Quality.js";
import type { ReadingValidationResult } from "./ReadingValidationResult.js";

export type ControllerSample = {
    T_SUCTION: number | null;
    P_EVAP: number | null;
    T_SAT: number | null;
    SH: number | null;
    VALVE_CMD: number | null;
    STATE: ControllerState | null;
    DEFROST_REQUEST: boolean | null;
    FAULT_REQUEST: boolean | null;
    SENSOR_VALID: boolean | null;
    ALARM_ACTIVE: boolean | null;
    SMV_POS: number | null;
    SMV_ENABLED: boolean | null;
    SMV_CONFIG_ERROR: boolean | null;
    PHYSICAL_SENSOR_VALID: boolean | null;
    SIMULATION_MODE: boolean | null;
    DEFROST_ACTIVE?: boolean | null;
    RESET_REQUEST?: boolean | null;
    HEARTBEAT?: number | null;
    APP_VERSION: string | null;
    transport_quality: Quality | null;
    receivedAtMilliseconds: number | null;
    recordedAtMilliseconds: number | null;
    readingValidationResult: ReadingValidationResult;
};
