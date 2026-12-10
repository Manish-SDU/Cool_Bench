import type { ControllerState } from "../Types/ControllerState.js";
import type { BooleanReadingField } from "../Types/BooleanReadingField.js";
import type { NumericalReadingField } from "../Types/NumericalReadingField.js";
import type { Quality } from "../Types/Quality.js";

export const numericalFields: ReadonlyArray<NumericalReadingField> = [
    "T_SUCTION",
    "P_EVAP",
    "T_SAT",
    "SH",
    "VALVE_CMD",
    "SMV_POS",
    "receivedAtMilliseconds",
    "recordedAtMilliseconds",
];

export const allowedStates: ReadonlyArray<ControllerState> = [
    "INIT",
    "NORMAL",
    "DEFROST",
    "FAULT",
];

export const booleanFields: ReadonlyArray<BooleanReadingField> = [
    "DEFROST_REQUEST",
    "FAULT_REQUEST",
    "SENSOR_VALID",
    "ALARM_ACTIVE",
    "SMV_ENABLED",
    "SMV_CONFIG_ERROR",
    "PHYSICAL_SENSOR_VALID",
    "SIMULATION_MODE",
];

export const allowedQualities: ReadonlyArray<Quality> = [
    "MOCK",
    "LIVE_VALID",
    "STALE",
    "DISCONNECTED",
];
