import type { PressureTemperatureReferencePoint } from "./PressureTemperatureReferencePoint.js";
import type { ExpectedQuality } from "./ExpectedQuality.js";

export type TestValidationSettings = {
    expectedQuality: ExpectedQuality;
    expectedControllerAppVersion: string;
    referenceName: string;
    pressureTemperatureReference: PressureTemperatureReferencePoint[];
    maximumReadingAgeMilliseconds: number;
    maximumReadingGapMilliseconds: number;
    calculationToleranceKelvin: number;
    setupTimeoutMilliseconds: number;

    initialConditions: {
        temperatureCelsius: number;
        pressureBarAbsolute: number;
        temperatureToleranceCelsius: number;
        pressureToleranceBar: number;
    };

    normalSuperheat: {
        minimumDurationMilliseconds: number;
        minimumSuperheatKelvin: number;
        maximumSuperheatKelvin: number;
        minimumValveOpeningPercent: number;
        maximumValveOpeningPercent: number;
    };

    highSuperheat: {
        minimumTemperatureIncreaseKelvin: number;
        minimumSuperheatIncreaseKelvin: number;
        minimumValveOpeningIncreasePercent: number;
        maximumResponseTimeMilliseconds: number;
    };

    defrost: {
        maximumEntryTimeMilliseconds: number;
        minimumDurationMilliseconds: number;
        maximumDurationMilliseconds: number;
        valveOpeningPercent: number;
        valveOpeningTolerancePercent: number;
        minimumRecoveryDurationMilliseconds: number;
    };
};
