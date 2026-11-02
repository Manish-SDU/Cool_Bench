import type { ControllerSample } from "./ControllerSample.js";
import type { ControllerState } from "./ControllerState.js";
import type { Quality } from "./Quality.js";

export type ValidControllerSample = ControllerSample & {
    T_SUCTION: number;
    P_EVAP: number;
    T_SAT: number;
    SH: number;
    VALVE_CMD: number;
    STATE: ControllerState;
    receivedAtMilliseconds: number;
    recordedAtMilliseconds: number;
    DEFROST_REQUEST: boolean;
    FAULT_REQUEST: boolean;
    SENSOR_VALID: boolean;
    ALARM_ACTIVE: boolean;
    APP_VERSION: string;
    transport_quality: Quality;
};
