// src/modules/business-os/takenEvents.js
//
// Events tussen Prioriteiten (PrioriteitenMatrix) en de week (GinoWeek), 4 dec 2026.
// TAAK_SLEEP_EVENT: detail { fase: 'beweeg' | 'los' | 'weg', x, y, taak }.
// TAKEN_GEWIJZIGD: een taak is ingepland of gewijzigd; lijsten laden opnieuw.
export const TAAK_SLEEP_EVENT = 'business-os-taak-sleep'
export const TAKEN_GEWIJZIGD = 'business-os-taken-gewijzigd'
