import type { ControllerSample } from "./ControllerSample.js";
import type { ControllerState } from "./ControllerState.js";
import type { Quality } from "./Quality.js";

type ValidControllerSampleBase = Omit<
    ControllerSample,
    | "T_SUCTION"
    | "P_EVAP"
    | "T_SAT"
    | "SH"
    | "VALVE_CMD"
    | "STATE"
    | "receivedAtMilliseconds"
    | "recordedAtMilliseconds"
    | "DEFROST_REQUEST"
    | "FAULT_REQUEST"
    | "SENSOR_VALID"
    | "ALARM_ACTIVE"
    | "APP_VERSION"
    | "transport_quality"
> & {
    T_SUCTION: number;
    P_EVAP: number;
    VALVE_CMD: number;
    receivedAtMilliseconds: number;
    recordedAtMilliseconds: number;
    DEFROST_REQUEST: boolean;
    FAULT_REQUEST: boolean;
    SENSOR_VALID: boolean;
    ALARM_ACTIVE: boolean;
    APP_VERSION: string;
    transport_quality: Quality;
};

export type ValidControllerSample =
    | (ValidControllerSampleBase & {
        STATE: "DEFROST";
        T_SAT: number | null;
        SH: number | null;
    })
    | (ValidControllerSampleBase & {
        STATE: Exclude<ControllerState, "DEFROST">;
        T_SAT: number;
        SH: number;
    });
