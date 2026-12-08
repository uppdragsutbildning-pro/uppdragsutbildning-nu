// Inställningar för rapporterna som kan behöva justeras utan större kodändring.

// Minsta antal svarande i en bransch innan branschjämförelsen visas i rapporten (anonymitet).
// Kan åsidosättas med VITE_INDUSTRY_BENCHMARK_MIN.
const envMin = Number(import.meta.env.VITE_INDUSTRY_BENCHMARK_MIN);
export const INDUSTRY_BENCHMARK_MIN: number = Number.isFinite(envMin) && envMin > 0 ? Math.floor(envMin) : 10;

// Fördjupningen (ca 20 sidor, PDF) är en betald funktion och därför låst som standard. Betalning finns ännu inte i
// plattformen: sätt VITE_DEEP_REPORT_UNLOCKED=true för att öppna den (test eller tills betalning är på plats).
// Kortrapporten är gratis men kräver registrering. Admin ser alltid fördjupningen.
export const DEEP_REPORT_LOCKED: boolean = import.meta.env.VITE_DEEP_REPORT_UNLOCKED !== 'true';
