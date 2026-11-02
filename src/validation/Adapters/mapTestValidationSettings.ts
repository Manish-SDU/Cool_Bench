import { parseCriteria, type Criteria, type Mode } from "../../contract.js";
import type { TestValidationSettings } from "../Types/TestValidationSettings.js";

export function mapTestValidationSettings(criteria: Criteria, mode: Mode): TestValidationSettings {
    if (mode !== "MOCK" && mode !== "LIVE") throw new Error("Test mode must be MOCK or LIVE.");
    const config = parseCriteria(criteria);

    return {
        expectedQuality: mode === "MOCK" ? "MOCK" : "LIVE_VALID",
        expectedControllerAppVersion: config.controller_app_version,
        referenceName: config.reference_id,
        pressureTemperatureReference: config.reference_points.map(([pressure, temperature]) => ({
            pressureBarAbsolute: pressure,
            saturationTemperatureCelsius: temperature,
        })),
        maximumReadingAgeMilliseconds: config.max_sample_age_ms,
        maximumReadingGapMilliseconds: config.max_sample_age_ms,
        calculationToleranceKelvin: config.sh_tolerance_k,
        setupTimeoutMilliseconds: config.setup_timeout_ms,
        initialConditions: {
            temperatureCelsius: config.target_temperature_c,
            pressureBarAbsolute: config.target_pressure_bar,
            temperatureToleranceCelsius: config.temperature_tolerance_c,
            pressureToleranceBar: config.pressure_tolerance_bar,
        },
        normalSuperheat: {
            minimumDurationMilliseconds: config.baseline_hold_ms,
            minimumSuperheatKelvin: config.normal_sh_min_k,
            maximumSuperheatKelvin: config.normal_sh_max_k,
            minimumValveOpeningPercent: config.valve_min_pct,
            maximumValveOpeningPercent: config.valve_max_pct,
        },
        highSuperheat: {
            minimumTemperatureIncreaseKelvin: config.high_temperature_step_c,
            minimumSuperheatIncreaseKelvin: config.high_sh_increase_k,
            minimumValveOpeningIncreasePercent: config.high_valve_increase_pct,
            maximumResponseTimeMilliseconds: config.high_response_timeout_ms,
        },
        defrost: {
            maximumEntryTimeMilliseconds: config.defrost_entry_timeout_ms,
            minimumDurationMilliseconds: config.defrost_duration_ms - config.defrost_tolerance_ms,
            maximumDurationMilliseconds: config.defrost_duration_ms + config.defrost_tolerance_ms,
            valveOpeningPercent: config.defrost_valve_pct,
            valveOpeningTolerancePercent: config.valve_tolerance_pct,
            minimumRecoveryDurationMilliseconds: config.recovery_hold_ms,
        },
    };
}
